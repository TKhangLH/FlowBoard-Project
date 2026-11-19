# PBI-045 — Bàn giao Backend cho Uyên

Ngày kiểm tra: 18/11/2026. Nhánh `feature/PBI-045-invitation-be`, tạo từ main cục bộ `fe049a9`.
Nguồn: nội dung issue #139 do người dùng cung cấp, thiết kế đề xuất và `docs/features/invite_member.feature` (giữ nguyên).

## Phạm vi và quyết định tương thích

- Email một/nhiều người, link chia sẻ, pending, đổi role lời mời, revoke, preview và accept cho Board/Workspace.
- Tái sử dụng auth Bearer hiện tại, bảng users/membership, policy PBI-009, API đổi role/xóa thành viên và queue/worker/template PBI-041.
- Board quản lý lời mời: chỉ Board Admin. Workspace OWNER/ADMIN quản lý lời mời Workspace; không thừa hưởng quyền Board.
- Role được mời: Board `Member | Observer`; Workspace `MEMBER`. Không thêm Observer vào Workspace, không cấp role quản trị qua invitation. API quản lý role thành viên hiện hữu vẫn giữ policy riêng.
- Workspace xóa người khác vẫn chỉ OWNER; ADMIN không có quyền này theo repository hiện tại. Không mở rộng RBAC để khớp giả định Workspace có cùng role với Board.
- Link chia sẻ dùng nhiều lần đến khi hết hạn/revoke. Email invite dùng một lần. Đây là lựa chọn từ thiết kế đề xuất, cần Product xác nhận nếu muốn thay đổi chính sách.
- TTL lấy cấu hình PBI-041 `MAIL_QUEUE_TTL_SECONDS`, giới hạn tối đa 7 ngày; mặc định hiện có **86400 giây (24 giờ)**. Không thêm cấu hình bí mật hoặc sửa file môi trường.
- Batch tối đa 50 địa chỉ trước dedupe, nguyên tử toàn bộ; trim/lowercase theo Auth, giữ dấu chấm và `+tag`.

## API Contract

JSON thành công: `{ "data": ... }`. Lỗi: `{ "error": { "code": "...", "message": "...", "details": ... } }`, `details` chỉ có khi cần.
Các API quản trị và accept cần `Authorization: Bearer <accessToken>`. Dùng cùng phiên Auth hiện có.
Tất cả route invitation trả `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.

Đặt `S=/api/boards/{boardId}` hoặc `S=/api/workspaces/{workspaceId}`. Các ID là UUID.

| Method | Path | Body | HTTP / data |
| --- | --- | --- | --- |
| POST | `S/invitations/email` | `{ emails: string[], role }` | 201 / `Invitation[]` |
| POST | `S/invitations/links` | `{ role }` | 201 / `Invitation & { inviteUrl }` |
| GET | `S/invitations` | Không | 200 / `Invitation[]` pending và chưa hết hạn |
| PATCH | `S/invitations/{inviteId}` | `{ role }` | 200 / `Invitation` đã cập nhật |
| DELETE | `S/invitations/{inviteId}` | Không | 200 / `Invitation` trạng thái revoked |
| GET | `/api/invitations/{token}` | Không, public | 200 / `Preview` |
| POST | `/api/invitations/{token}/accept` | Không, cần Auth | 200 / `{ scopeType, scopeId, role }` |

`Invitation`:

```typescript
{
  id: string;
  kind: 'email' | 'link';
  boardId: string | null;
  workspaceId: string | null;
  email: string | null; // chỉ admin scope được xem
  role: 'Member' | 'Observer' | 'MEMBER';
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: string; // ISO 8601 UTC
  createdAt: string;
}
```

`Preview` chỉ có `{ scopeType: 'board'|'workspace', name, role, expiresAt, requiresAuth: true }`.
`requiresAuth` mô tả điều kiện accept, không cho biết phiên của người gọi. Public preview không trả email, userId, danh sách thành viên hay token.
Thời điểm hết hạn là `now >= expiresAt`; pending đã hết hạn không nằm trong GET list, dù trạng thái DB còn pending.

Ví dụ:

```http
POST /api/boards/{boardId}/invitations/email
Authorization: Bearer <accessToken>
Content-Type: application/json

{"emails":["new@example.invalid","second@example.invalid"],"role":"Member"}
```

201 chỉ xác nhận invitation và email job đã commit, **không xác nhận SMTP đã gửi**.
Response email không có inviteUrl/token. Response tạo link trả inviteUrl đúng một lần; GET list không thể lấy lại URL đó.
Nếu một email không hợp lệ/đã là member/đang có lời mời, toàn batch thất bại và không tạo thêm invitation/job.

| HTTP | code | Điều kiện |
| --- | --- | --- |
| 400 | INVALID_REQUEST | Body/role/email/UUID scope không hợp lệ; field thừa bị từ chối |
| 401 | UNAUTHENTICATED | Thiếu/sai access token ở quản trị/accept |
| 403 | FORBIDDEN | Không có quyền ở đúng scope; email nhận khác email tài khoản |
| 404 | NOT_FOUND | Scope/invitation không tồn tại hoặc invitation thuộc scope khác |
| 409 | CONFLICT | Email đã là member hoặc đang có invitation pending |
| 410 | INVITATION_INVALID | Token sai định dạng/không tồn tại/hết hạn/revoked; email invite đã dùng; quản lý invite không còn hiệu lực |
| 503 | SERVICE_UNAVAILABLE | DB/queue lỗi; rollback toàn transaction |

409 Board đã có member giữ nguyên thông báo **“Email này đã là thành viên của Board”**; Workspace thay tên tài nguyên tương ứng.
409 có `error.details.email` cho địa chỉ gây lỗi. 410 giữ nguyên **“Liên kết mời không hợp lệ hoặc đã hết hạn.”**.

### API membership hiện hữu — giữ nguyên

| Method / path | Body / quyền |
| --- | --- |
| PATCH `/api/boards/{boardId}/members/{userId}` | `{ role: 'Admin'|'Member'|'Observer' }`, Board Admin |
| DELETE `/api/boards/{boardId}/members/{userId}` | Board Admin; cấm tự xóa/hạ quyền chính mình |
| PATCH `/api/workspaces/{workspaceId}/members/{userId}` | `{ role: 'OWNER'|'ADMIN'|'MEMBER' }`, chỉ OWNER theo API cũ |
| DELETE `/api/workspaces/{workspaceId}/members/{userId}` | OWNER xóa người khác hoặc thành viên tự rời; không xóa owner_id |

Các API này không được định nghĩa lại trong module invitations. Quy tắc bảo vệ self Admin của Board bảo đảm luôn còn Admin trong các thao tác membership được hỗ trợ.

## Luồng FE cần tích hợp

1. Modal gửi đúng role theo scope, xử lý batch nguyên tử và lỗi `details.email`; sau 201 tải lại pending, thông báo đã tiếp nhận/đang chờ.
2. Copy `inviteUrl` ngay sau tạo link. Backend giữ URL PBI-041 hiện hữu: **`{EMAIL_APP_URL}/invitations/accept?token=...`** cho cả email và link.
3. BDD yêu cầu `/invite/:token`: Uyên cần cho trang này và URL PBI-041 cùng vào một luồng. Không đổi URL PBI-041 ngầm trong BE.
4. GET public preview; chưa đăng nhập thì giữ token qua login/register. Khi có access token mới gọi POST accept, sau đó điều hướng theo scopeId.
5. BE không tự tạo user hay tự accept khi đăng ký. Auth main hiện cho đăng ký/đăng nhập khi chưa verified email; module này giữ đúng policy đó. Nếu team bổ sung bắt buộc verified, phải phối hợp Auth và test riêng.
6. Email mời gửi sang địa chỉ khác không thể nhận bằng tài khoản khác email. Email nhận lại sau accepted trả 410; link đã dùng lại trả membership hiện có, giữ role cũ.
7. Đổi role invitation ảnh hưởng lần accept sau; email đã gửi có thể chứa role trước đó. Preview là role hiện tại. Revoke không xóa membership đã nhận trước commit revoke.
8. FE không ghi token vào analytics/log; thiết lập no-referrer ở trang mời và bỏ token khỏi URL sau khi xử lý. Token là bí mật truy cập.

BDD 10 chỉ được xác minh phần BE: preview public, accept 401 khi chưa đăng nhập, đăng ký/đăng nhập rồi accept thành công. Redirect/giữ token/tự gọi accept ở FE cần Uyên và E2E kiểm thử, chưa đánh dấu nghiệm thu E2E.

## DB, token và cạnh tranh

- `0008_invitations.sql` thêm `invitations` và `invitation_acceptances`; không sửa migration cũ.
- FK cascade, CHECK đúng một scope, kind/email, role theo scope, trạng thái/timestamps và token hash 64 hex; unique token, unique pending email mỗi scope và unique acceptance mỗi user/invite.
- Token CSPRNG 32 byte → base64url 43 ký tự; DB invitation chỉ giữ SHA-256. Raw token trong job PBI-041 được AES-256-GCM mã hóa; worker xóa ciphertext khi kết thúc theo lifecycle PBI-041. Không lưu token plaintext trong DB/log/list.
- Scope row lock trước invitation row lock, cùng thứ tự scope của Board operations PBI-009. Quyền được kiểm tra trong transaction; session cũ không giữ quyền sau khi mất membership.
- Scope lock tuần tự hóa tạo cùng email/batch, tránh deadlock do thứ tự email; unique index vẫn là rào chắn DB. Pending đã hết hạn được chuyển revoked trước mời lại.
- Accept/revoke/role update dùng FOR UPDATE; kiểm thời gian sau khi chờ khóa. Membership INSERT ON CONFLICT DO NOTHING giữ role cũ; acceptance audit chống trùng.
- Enqueue tạo queue từ **cùng PoolClient** với insert invitation. Không có SMTP call trong transaction. Test buộc lỗi queue và lỗi deferred trigger ở commit để chứng minh rollback cả invitation/job.
- PBI-041 nhận thêm metadata tùy chọn scopeType/role, đã mã hóa cùng payload. Caller cũ không truyền metadata giữ nguyên template/contract trước đó.

### Triển khai migration

Chưa chạy trên Supabase hay DB chia sẻ. SQL mới đã chạy trên PostgreSQL tạm 18.6 với schema auth/membership tổng hợp.
Repository hiện có các migration 0006/0007 nằm ngoài journal lịch sử (journal dừng ở 0005). Bản bàn giao tiếp tục cùng cách cung cấp SQL additive, **không tự sửa ledger/journal hay baseline reconciler**.
Lead cần rà soát thứ tự schema/migration và chọn runner deployment được duyệt để chạy SQL 0008 trong một transaction sau khi bảng users/workspaces/boards/membership và email_jobs PBI-041 đã sẵn sàng. Không dùng `db:push` hay giả định `db:migrate` hiện tại tự áp dụng 0008.
Nhánh PBI-042 cục bộ có `0008_password_reset.sql`, chưa thuộc main dùng làm nền cho task này. Nếu PBI-042 được tích hợp trước, cần đối chiếu lại thứ tự/tên migration khi rebase; bản bàn giao không sửa migration của nhánh đó.

## TDD và kiểm thử thực tế

RED: unit test và suite API mới thất bại với module invitations chưa tồn tại. GREEN: thêm module/SQL, kiểm chứng thật bằng disposable DB. REFACTOR: hỗ trợ queue nhận transaction client, giữ metadata email tùy chọn, rà soát contract/log.
Không sửa test cũ, FE hay BDD. Fixture mới dùng sai thứ tự `Passwords.verify` đã được sửa theo `src/password.ts` (`verify(password, stored)`); không sửa kỳ vọng đăng nhập. Lần SMTP fail do Mailpit Windows panic ở `storage.InitDB` khi dùng `:memory:`; chuyển sang SQLite tạm, giữ kỳ vọng phải gửi thật.

Sự cố cần ghi nhận: lần RED API ban đầu import `createDatabase` từ `src/db/db.ts` đã kích hoạt side effect dotenv tự nạp file môi trường. Không in nội dung/giá trị cấu hình và chưa kết nối DB ở bước đó. Đã loại import này, dùng `drizzle(pool)` với pool tạm; các lần chạy sau không có side effect này. Đây là sai sót ở fixture mới, không thay đổi module môi trường hiện hữu ngoài phạm vi.

| Kiểm tra | Kết quả |
| --- | --- |
| Unit mới `invitation.test.ts` | 7 pass |
| PostgreSQL + API + Mailpit `invitation.postgres.test.ts` | 21 pass, 0 skip ở lần cuối; gồm 10 BDD ở tầng BE, role/scope, batch, privacy, concurrent create/accept/revoke/role, rollback, migration parity cột/CHECK/index/FK |
| API regression | 49 suite pass / 7 suite skip; 763 test pass / 40 test skip. Các suite DB/SMTP cần launcher riêng như dòng trên |
| `pnpm test` toàn repo | Fail ở FE ngoài phạm vi; API pass. Quan sát lỗi nhãn view tiếng Anh/Việt, ListView metadata và Calendar màu nhãn |
| `pnpm typecheck` | Pass API + FE |
| `pnpm lint` | Pass, 4 warning API và 4 warning FE có sẵn trong file không sửa |
| `pnpm build` | Pass API + FE, warning bundle/dynamic import FE |
| `git diff --check` | Pass |

Lệnh Windows dùng `pnpm.cmd` vì PowerShell chặn `pnpm.ps1`:

```powershell
pnpm.cmd --filter @flowboard/api exec vitest run tests/invitation.test.ts
pnpm.cmd --filter @flowboard/api test
pnpm.cmd --filter @flowboard/api test:pbi045:local
# Mailpit chạy riêng trên 127.0.0.1:1025 (SMTP), 127.0.0.1:8025 (HTTP):
pnpm.cmd --filter @flowboard/api test:pbi045:local --mailpit
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd build
git diff --check
```

Runner khởi tạo cluster/data directory tạm, DB tên có UUID; xóa cấu hình DB và credentials kế thừa khỏi child env; kiểm marker, loopback, port, cluster name/data directory trước ghi; dừng cluster rồi kiểm đường dẫn tạm trước cleanup. Không đọc `.env` và không fallback sang DATABASE_URL.
Test SMTP chỉ tìm/đọc email thuộc recipient tổng hợp UUID của lần chạy; không liệt kê inbox chung. Mailpit Windows có thể dùng file SQLite mới trong `.cache` và cờ `--disable-version-check --smtp-disable-rdns`, không dùng `:memory:` trên bản đã thử.

## File thay đổi

- `apps/api/src/invitations/{schema,service,routes}.ts`: validation/token, transaction/business/RBAC và HTTP contract.
- `apps/api/src/app.ts`, `apps/api/index.ts`: DI và wiring production.
- `apps/api/src/db/schema.ts`, `apps/api/drizzle/0008_invitations.sql`: schema/migration additive.
- `apps/api/src/email/{contracts,validation,service,templates,queue}.ts`: transaction client và metadata tùy chọn.
- `apps/api/tests/invitation.test.ts`, `invitation.postgres.test.ts`, `invitation.ddl.fixture.ts`, `pbi045-disposable-guard.ts`: test mới và fixture/guard.
- `apps/api/scripts/test-pbi045-local.ts`, `apps/api/tsconfig.scripts.json`, `apps/api/package.json`: runner và lệnh kiểm thử.
- `docs/pbi-045-invitation-be.md`: bàn giao này.

Không commit, push, merge hay tạo PR. FE/E2E, xác nhận chính sách link, thứ tự deployment migration và các lỗi FE là các đầu việc phối hợp còn lại.
