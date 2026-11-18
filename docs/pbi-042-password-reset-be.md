# PBI-042 — Forgot / Reset Password BE

Ngày kiểm chứng: 17/11/2026 (Asia/Saigon). Branch: `feature/PBI-042-reset-password-be`.
Nguồn: `AGENTS.md`, `docs/features/forgot_password.feature` (9 scenarios), Auth PBI-006 và EmailService PBI-041.
Preflight: working tree sạch; fetch origin thành công; HEAD/main/origin/main cùng `fe049a9`, không cần merge.
Không đọc file môi trường, không dùng dữ liệu thật, không chạy migration trên DB dùng chung; chưa commit/push/PR.

## Kiến trúc

```mermaid
flowchart TD
  Entry[index.ts] --> App[buildApp]
  App --> Routes[password-reset/routes.ts]
  Routes --> Validation[auth-validation.ts]
  Routes --> Service[password-reset/service.ts]
  Service --> Repo[password-reset/repository.ts]
  Repo --> Limits[password_reset_limits]
  Repo --> Tx[PoolClient transaction]
  Tx --> Users[users: password_hash + auth_version]
  Tx --> Reset[password_reset_tokens]
  Tx --> Refresh[refresh_tokens]
  Tx --> Email[EmailService + EmailQueue bound to PoolClient]
  Email --> Jobs[email_jobs: encrypted payload]
  Jobs --> Worker[PBI-041 worker / SMTP]
  App --> Guard[JWT auth_version compared with DB]
  Guard --> SSE[HTTP + SSE revalidation]
```

`buildApp({ passwordResetRepo })` nhận dependency tùy chọn để fixture/module cũ không phải tạo SMTP hoặc timer.
Production entrypoint luôn truyền repository thật. Hai prefix `/api/auth` (chuẩn repo) và `/auth` (yêu cầu PBI)
dùng chung service, quota, validation, Origin allowlist, JSON requirement, response envelope và no-store.
Các fixture PBI-006 không truyền reset repository vẫn giữ phạm vi Auth cũ; test HTTP PBI-042 kiểm chứng route được mount khi có dependency.

EmailQueue nhận `Pick<Pool, 'query'>`, tương thích cả Pool và PoolClient. Không thêm SMTP adapter hay thay đổi
worker PBI-041. Business repository tạo EmailService từ queue gắn đúng connection đang có transaction.

## Database và migration

Migration additive: `apps/api/drizzle/0008_password_reset.sql`, sau file mới nhất hiện có `0007_email_jobs.sql`.

| Object | Cấu trúc |
| --- | --- |
| `users.auth_version` | INTEGER NOT NULL DEFAULT 0; CHECK >= 0 |
| `password_reset_tokens` | UUID PK; user_id FK users CASCADE; token_hash TEXT; created_at/expires_at TIMESTAMPTZ NOT NULL; used_at/revoked_at nullable |
| `password_reset_limits` | identifier_hash TEXT PK; window_started_at TIMESTAMPTZ NOT NULL; request_count INTEGER CHECK 1..4 |

Unique index token_hash; partial unique user_id WHERE used_at/revoked_at IS NULL; index `(expires_at,id)`.
CHECK expiry > creation. Bảng quota có index `(window_started_at,identifier_hash)`.
Partial unique index tính cả token hết hạn nhưng chưa thu hồi: request mới luôn thu hồi hàng cũ trước insert,
nên database bảo đảm tối đa một hàng chưa dùng/chưa thu hồi cho mỗi user, không dựa vào biểu thức thời gian trong index.

Không lưu token gốc trong bảng reset. SHA-256 dùng cho token ngẫu nhiên 32 byte; password dùng Argon2id.
Token gốc chỉ được truyền cho EmailService và lưu dưới dạng ciphertext AES-GCM trong email_jobs của PBI-041.
Idempotency key là `reset_password:<reset-record-id>`; không chứa email/token.

Cleanup mỗi 10 phút, tối đa 500 hàng/bảng/lượt, không chồng lấn trong process:
token hết hạn hơn 7 ngày; quota có window bắt đầu hơn 1 ngày. CTE `FOR UPDATE SKIP LOCKED` tránh hàng đang xử lý.
Cleanup dừng và chờ lượt đang chạy trước Pool.end. Hiệu lực token do kiểm tra expiry, không phụ thuộc cleanup.

## API contract

Tất cả POST cần Origin nằm trong allowlist và Content-Type application/json; response `Cache-Control: no-store`.

### POST /api/auth/forgot-password hoặc /auth/forgot-password

Body strict: `{ "email": "<email>" }`. Trim/lowercase, tối đa 254 ký tự, validate bằng Zod.

HTTP 200, email tồn tại/không tồn tại/chưa verified/không có password_hash cùng response:

```json
{
  "data": null,
  "message": "Nếu email bạn đã nhập có trong hệ thống, chúng tôi đã gửi một liên kết đặt lại mật khẩu đến địa chỉ đó."
}
```

HTTP 429 + `Retry-After` (số giây làm tròn lên, tối thiểu 1):

```json
{
  "error": {
    "code": "TOO_MANY_REQUESTS",
    "message": "Quá nhiều yêu cầu. Vui lòng thử lại sau."
  }
}
```

### POST /api/auth/reset-password hoặc /auth/reset-password

Body strict: `{ "token": "<token>", "password": "<new-password>", "confirmPassword": "<same-password>" }`.
Confirmation nằm trong API contract và được BE kiểm tra.
Password dùng chung schema với register: 8..1024 ký tự, có hoa/thường/số/ký tự đặc biệt; không trim password.
Token canonical base64url, đúng 32 byte (43 ký tự).

HTTP 200: `{ "data": null, "message": "Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập." }`.
Xóa refresh cookie của trình duyệt gọi bằng cùng Path/Domain/Secure/SameSite; không phát access/refresh token mới.

HTTP 400 `INVALID_REQUEST`:

- Token sai, hết hạn, dùng rồi hoặc bị thay thế: `Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ`.
- Confirmation khác/thiếu: `Mật khẩu không khớp`.
- Password yếu: message chính sách mật khẩu hiện tại.

Origin sai 403, non-JSON 415, DB không khả dụng ở quota/reset 503 theo envelope chung.

## Thuật toán và concurrency

Forgot:

1. Validate/normalize email; SHA-256 email chuẩn hóa làm khóa quota.
2. UPSERT PostgreSQL nguyên tử, commit quota trước lookup user. Fixed window 15 phút, cho phép 3 request;
   request thứ 4 trở đi trả 429. Counter bão hòa ở 4, request bị chặn không kéo dài window.
3. Sinh random token 32 byte, SHA-256 và TTL 20 phút.
4. Transaction: SELECT user FOR UPDATE; nếu thiếu user/verified/password hash thì không tạo token/job.
5. Thu hồi reset token cũ, insert hash token mới, gọi PBI-041 enqueue cùng PoolClient; commit.
6. HTTP 200 chung; không chờ SMTP.

Quota tồn tại cho cả email không có account nên status/body/header và hành vi 429 không phụ thuộc account tồn tại.
Quota không rollback cùng lỗi email để request lỗi vẫn bị tính lượt.
Lỗi issue/enqueue rollback token mới và thao tác thu hồi token cũ; public response vẫn chung 200 để không lộ account
qua lỗi chỉ xuất hiện ở nhánh có người nhận. Ghi event an toàn `password_reset_issue_failed` cho vận hành.
200 là phản hồi trung lập, không bảo đảm inbox delivery; SMTP do worker chịu trách nhiệm.

Reset:

1. Validate body/password/confirmation trước khi consume token.
2. Hash token, lookup sơ bộ; kiểm tra expiry/used/revoked trước Argon2.
3. Hash password bằng implementation Argon2id PBI-006, bên ngoài transaction giữ khóa.
4. Transaction khóa user trước rồi SELECT reset token FOR UPDATE, kiểm tra lại token với thời gian lấy sau khóa.
5. Cập nhật password_hash, tăng auth_version; consume token; revoke mọi refresh token chưa revoked của user,
   qua mọi family; revoke reset token còn lại; commit toàn bộ.
6. Trả thành công; không tự đăng nhập, không reset failed_login_count hoặc locked_until.

Khóa user trước token giữ cùng thứ tự với login/refresh/logout. Hai reset cùng token chỉ một thành công;
hai forgot được serialize và chỉ token của transaction sau cùng còn hoạt động. Reset/refresh/login đồng thời:
phiên phát trước reset bị revoke/version mismatch; refresh sau reset bị từ chối, login sau reset cần password mới.
DB/trigger lỗi rollback password, version, token consumption và refresh revocation cùng nhau.
Token tại đúng expiry (`expires_at <= now`) bị từ chối.

## Thu hồi phiên và bảo mật

JWT mới mang integer `auth_version`; login/register/refresh lấy version của user đang khóa.
Guard so sánh version với users trong DB cho mỗi lần xác thực, gồm verifySession mà SSE dùng lại.
JWT cũ thiếu claim được đọc như version 0: giữ phiên hiện có trước reset, bị từ chối sau khi version tăng.
Refresh còn record nhưng version không khớp cũng không được rotate.

Không có bảng/session mechanism mới; tiếp tục dùng refresh family hiện tại.
SSE đóng ở lần kiểm tra event/heartbeat kế tiếp; request đã vượt guard không tự bị hủy.
Email đang gửi có thể vẫn đến sau khi token cũ bị thu hồi; reset endpoint luôn từ chối link đó.
Worker là at-least-once, email gửi lặp không tạo thêm token và không cho phép consume lần hai.

Không log email, password/hash, token, request body, Authorization, cookie hoặc link email.
HTTP log serializers sẵn có chỉ giữ ID/method/status; lỗi issue/cleanup chỉ ghi tên event an toàn.
CTA lấy origin tin cậy từ config PBI-041, không lấy Host/redirect từ request.
Không thêm limiter IP; quota hiện theo email theo quyết định PBI. Response không có bảo đảm constant-time;
trường hợp user đủ điều kiện có thêm bước ghi/mã hóa. Cần giám sát spam phân tán nhiều email và backlog queue.
Frontend cần tránh token rò qua referrer/analytics; FE redirect/login UI nằm ngoài thay đổi này.

## Test evidence và cách chạy

Node 22.20.0, Vitest 3.2.7, PostgreSQL 18.6. TDD ghi nhận RED khi chưa có service/repository/cleanup;
HTTP test `/auth` cũng RED vì thiếu error envelope, sau sửa handler đã GREEN. Không thay assertion regression cũ.

| BDD | Bằng chứng |
| --- | --- |
| 1 Email tồn tại | Token hash, TTL 20 phút, encrypted job; SMTP → Mailpit → reset → login thật |
| 2 Email không tồn tại | Cùng body/header, không token/job; kiểm tra thêm unverified và NULL password |
| 3 Reset hợp lệ | Argon2id thật; password mới hoạt động; thu hồi mọi family/access; giữ lock/counter |
| 4 Hết hạn | Cùng lỗi; kiểm tra expiry sau lấy khóa, gồm đúng biên |
| 5 Đã dùng | Cùng lỗi; request dùng lại không cập nhật password |
| 6 Không hợp lệ | Cùng lỗi cho format sai/hash không có/revoked |
| 7 Password yếu | Không consume; token còn dùng được với password hợp lệ |
| 8 Confirmation khác | Đúng message; không consume |
| 9 Rate limit | 8 request đồng thời qua pool nhiều connection: 3x200 + 5x429, cho cả email có/không có user |

Unit/API/version: 16 test mới. PostgreSQL/Mailpit: 18 test mới (17 DB + 1 SMTP/inbox),
bao gồm hai reset/two forgot đồng thời, reset/refresh, reset/login, lỗi enqueue, lỗi consume/revoke,
migration upgrade có dữ liệu tổng hợp trước đó, schema parity/constraints và cleanup hàng đang khóa.
Không cộng test lặp nhiều lần thành test duy nhất mới; fake không được dùng để chứng minh PostgreSQL concurrency.

Lệnh ở root:

```text
pnpm.cmd --filter @flowboard/api test
pnpm.cmd --filter @flowboard/api test:pbi042:local
pnpm.cmd --filter @flowboard/api test:pbi042:local --mailpit
pnpm.cmd --filter @flowboard/api test:pbi042:local --auth-regression
pnpm.cmd --filter @flowboard/api test:pbi042:local --sql-upgrade
pnpm.cmd --filter @flowboard/api test:pbi042:local --history-regression
pnpm.cmd --filter @flowboard/api test:pbi042:local --module=comments
pnpm.cmd --filter @flowboard/api test:pbi042:local --module=checklists
pnpm.cmd --filter @flowboard/api test:pbi042:local --module=card.assignees
pnpm.cmd --filter @flowboard/api test:pbi042:local --module=activity
pnpm.cmd --filter @flowboard/api typecheck
pnpm.cmd --filter @flowboard/api lint
pnpm.cmd --filter @flowboard/api build
git diff --check
```

Launcher chỉ truyền environment allowlist hệ thống, không kế thừa DB/credentials/dotenv; tạo cluster/port/DB UUID riêng,
kiểm tra data_directory, cluster_name, actor, loopback và marker trước mutation. Suite module dùng DB card riêng
trong cùng cluster được launcher tạo. Cleanup xác minh scope thư mục temp trước khi dọn và dừng cluster.
Vitest `envDir: false`. `--mailpit` cần Mailpit loopback 1025/8025 sẵn có; chỉ tìm mail theo recipient tổng hợp UUID,
không đọc inbox chung. Trong lượt này dùng binary sẵn có `C:/tools/Mailpit/mailpit.exe`, không cài phần mềm.

### Kết quả thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| PBI-042 unit/API/JWT | **Pass 16/16** |
| PBI-042 PostgreSQL + Mailpit | **Pass 18/18** |
| API default suite, lượt đầy đủ cuối | **Fail: 771 pass, 1 fail, 37 skip**; lỗi Timeline Activity không ổn định |
| PostgreSQL PBI-011 Card | **Pass 7/7** |
| PostgreSQL PBI-041 Email | **Pass 13/13** |
| PBI-041 Mailpit reset/invitation regression | **Pass 2/2**; SMTP/inbox thật |
| Reconciliation + shared user | **Pass 17/17**, sau bổ sung migration thật vào fixture shared-user |
| PostgreSQL Comments / Checklists / Assignees | **Pass 1/1 mỗi suite** |
| PostgreSQL Auth cũ | **Blocked: suite setup fail**, 12 test chưa chạy; migration 0005 tham chiếu public.cards trong khi fixture dùng schema riêng |
| SQL upgrade cũ | **Fail: 6 pass, 1 fail**; test đòi logout 204, API trả 200 |
| PostgreSQL PBI-009 | **Fail: 11 pass, 1 fail**; test đòi message top-level thay vì error envelope |
| PostgreSQL PBI-030 | **Fail: 35 pass, 1 fail**; test đòi DTO chỉ cards/nextOffset trong khi API có thêm groups/lists/emptyBoardListsMessage |
| PostgreSQL Activity | **Blocked: setup fail**, 1 test chưa chạy; fixture INSERT lists.name nhưng schema là title |
| Typecheck / lint / build / diff check | Pass; lint có 4 warning có sẵn ngoài scope |
| FE/browser và shared/staging/production deployment | **Not Run** |

37 skip ở default suite gồm 18 PBI-042, 13 Email DB, 2 Email Mailpit và 4 module DB;
chúng được kiểm tra bằng launcher riêng theo kết quả ở trên, không coi skip là pass.
Lượt default trước khi bổ sung routes/version tests: 765 pass, 0 fail, 30 skip.

Các lỗi Auth, SQL upgrade, PBI-009, PBI-030 và setup Activity PostgreSQL đã tái hiện cùng lỗi trên source main `fe049a9`,
trong snapshot chọn lọc `.cache/pbi042-main-baseline` với cùng dependencies/Vitest/PostgreSQL,
không checkout/sửa main và không sao chép file môi trường. Lỗi Timeline tái hiện trên snapshot main:
5 lượt pass, 3 lượt fail trong 8 lượt độc lập; kết quả retry không được dùng để che lỗi của default suite.
Log đối chiếu local (một số là chunk cuối của tiến trình): `.cache/pbi042-verification/`.
Artifact SMTP regression PBI-041: `.cache/qa-pbi041-mailpit-2f48e59d8ba1401d8e438ce75e4f3531/`.
Không sửa assertion hoặc migration lịch sử để làm xanh; ghi nhận các lỗi ngoài phạm vi cho công việc tiếp theo.
Fixture postgres/sql-upgrade/shared-user chỉ được bổ sung migration 0008 thực để ứng dụng hiện tại có cột version;
không sửa kỳ vọng kiểm thử cũ.

## Deployment và giới hạn

`db:migrate` hiện là baseline reconciliation giới hạn; root journal dừng 0005 và không tự áp dụng 0006/0007/0008.
Không sửa journal/snapshot/receipt cũ, không dùng db:push hoặc startup migration để bỏ qua baseline.

1. Xác minh baseline Auth và email_jobs PBI-041, quyền DB và cấu hình email bằng quy trình vận hành được review.
2. Diễn tập SQL 0008 trên bản sao/disposable có dữ liệu tổng hợp; sao lưu theo quy trình triển khai.
3. Áp dụng 0008 một lần trong transaction qua migration runner/DBA đã review; SQL cố ý không IF NOT EXISTS để lộ drift.
4. Deploy code lên toàn bộ instance với maintenance/drain phù hợp trước khi mở reset: instance cũ không so sánh version
   có thể tiếp tục chấp nhận JWT cũ. Giữ ổn định key mã hóa queue; worker PBI-041 chịu trách nhiệm SMTP/retry/retention.
5. Smoke test bằng tài khoản tổng hợp đã verified, giám sát issue_failed/cleanup_failed, quota và queue backlog.

Không chạy lại baseline reconciliation sau additive upgrade để ép chấp nhận schema mới. Không hạ guard về bản bỏ qua
auth_version sau khi đã có reset; ưu tiên roll-forward để không hồi sinh access token cũ. Rollback DB cần thiết kế riêng,
không xóa token/version/dữ liệu một cách tự động. Bản thay đổi này chưa được triển khai vào database dùng chung.

Giới hạn: chưa có FE; không bảo đảm response constant-time hoặc inbox delivery; không hủy request đã qua guard;
SSE thu hồi ở lần event/heartbeat kế tiếp; không thêm IP quota/CAPTCHA; quota/email hash vẫn có thể dò từ điển nếu DB lộ.
Các test regression lỗi/block ở trên phải được theo dõi riêng; không tuyên bố toàn repository xanh.
