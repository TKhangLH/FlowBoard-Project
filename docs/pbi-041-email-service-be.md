# PBI-041 (#136) — Backend email infrastructure

Triển khai theo `PBI-041_Codex_input.md`, quyết định [A1]: PostgreSQL Durable Queue.
Không thêm Redis, route quên mật khẩu/mời thành viên, FE hay thay đổi BDD.
QA đã hoàn thành **15/15 test case Pass** trong phạm vi BE PBI-041, gồm delivery
thực tế qua Mailpit. Bằng chứng và giới hạn nghiệm thu tại
[`qa-pbi-041-acceptance.md`](qa-pbi-041-acceptance.md); kết quả không bao gồm
nghiệp vụ PBI-042/045 hoặc xác nhận triển khai staging/production.

## Interface và luồng thực tế

`src/email/contracts.ts` cung cấp `EmailService`, `EmailQueue`, `EmailSender`.
`attachEmailRuntime()` decorate `app.emailService` tại production entrypoint để
PBI-042/045 tái sử dụng. `buildApp()` riêng không tạo SMTP transport hoặc timer.

```ts
const accepted = await app.emailService.enqueue({
  type: 'reset_password',
  recipient: 'synthetic@example.invalid',
  token: syntheticActionToken,
  expiresAt: actionTokenExpiresAt,
  idempotencyKey: `reset_password:${businessEventId}`,
});
// { jobId, status: 'accepted' }: DB đã nhận, chưa khẳng định SMTP đã gửi.
```

Invitation dùng `type: 'invitation'` và thêm `boardName`. Caller tạo token, lưu
hash, quyết định TTL, xác thực quyền và bảo đảm token dùng một lần trong PBI-042/045.
Không đặt token/email trong idempotency key: dùng ID sự kiện ổn định, có namespace.
Lỗi validate trả `Invalid email command`; lỗi ghi DB trả `Email enqueue failed`.
HTTP mapping và thông báo chống enumeration thuộc route nghiệp vụ tương lai.

Service validate recipient, token, boardName, expiry trước khi insert. Không có
SMTP dependency trong service. Token và boardName được mã hóa AES-256-GCM
(nonce 96 bit ngẫu nhiên, tag 128 bit, envelope `v1`). AAD gắn job ID, loại mail,
recipient và expiry; sửa routing metadata làm xác thực payload thất bại.
Recipient vẫn là dữ liệu cá nhân dạng rõ: cần hạn chế quyền truy cập bảng.

Worker claim từng job bằng một câu lệnh CTE `SELECT ... FOR UPDATE SKIP LOCKED`
+ `UPDATE ... RETURNING` trong transaction PostgreSQL ngầm, ngắn. Sau khi câu
lệnh trả về không còn giữ transaction/connection khi gọi SMTP. Mỗi claim có
owner UUID mới và tăng attempts; `finish()` kiểm tra owner, attempt, status và
lease còn hiệu lực. Không claim trước cả batch rồi để job chờ SMTP của job trước.

SMTP adapter Nodemailer tạo pool một kết nối/một message, gửi HTML + plain text,
UTF-8, stable Message-ID theo job, tắt debug và chặn truy cập file/URL nội dung.
Mỗi lần gửi có absolute deadline; hết hạn force-close cả kết nối đang gửi.
STARTTLS bắt buộc hoặc implicit TLS ở staging/production; kiểm tra certificate
và TLS >= 1.2. SMTP 4xx/network tạm thời retry, SMTP 5xx/invalid envelope/auth
vĩnh viễn failed; mã lỗi lưu/log là mã chuẩn hóa, không raw exception/SMTP response.

Retry delay = `min(maxDelay, baseDelay * 2^(attempts-1) * (1 + random * 0.25))`.
Không retry sau maxAttempts hoặc khi lịch kế tiếp vượt expiry. Recovery lease
hết hạn dùng backoff/jitter tương tự; lease hết hạn ở lượt cuối chuyển failed.
Worker kiểm tra expiry ngay trước SMTP. Link có thể hết hạn khi SMTP/network
đang vận chuyển; caller vẫn phải validate expiry khi người dùng mở link.

Delivery là **at-least-once**. SMTP đã accept nhưng process chết/DB ack lỗi có
thể dẫn đến gửi lại sau recovery. Message-ID không bảo đảm exactly-once hay
inbox delivery. `sent` chỉ nghĩa SMTP đã chấp nhận người nhận, không phải đã đọc.

Maintenance chạy từng batch hữu hạn mỗi lượt poll: fail job hết TTL/hết attempts,
recover processing lease hết hạn, xóa terminal job quá retention. Terminal job
xóa ciphertext ngay; idempotency key giữ đến khi cleanup xóa hàng. Dedupe chỉ
có hiệu lực trong khoảng retention đó. TTL/cleanup cần worker hoạt động, không
phải DB tự xóa theo đồng hồ. Không log recipient, token, idempotency key,
HTML/text, key hay SMTP credentials. Log chỉ event/jobId/type/attempt/status/
safe code/duration và tổng expired/recovered/deleted mỗi maintenance.

## Migration và triển khai DB

Migration mới: `apps/api/drizzle/0007_email_jobs.sql`; schema tương ứng trong
`src/db/schema.ts`. Bảng không có phụ thuộc bảng nghiệp vụ. Có unique index
idempotency, partial indexes cho pending/lease/expiry/cleanup và CHECK trạng
thái, attempts, lease, payload, expiry.

Repo hiện có journal tổng hợp và baseline reconciliation runner giới hạn;
`0006_views_schema_and_indexes.sql` cũng chưa nằm trong journal. Không sửa
receipt, snapshot hoặc runner cũ để giả định một lịch sử triển khai thống nhất.
`db:migrate` hiện **không áp dụng 0007**. Không chạy root Drizzle journal,
`db:push` hay tự động migration khi khởi động server.

File 0007 là migration additive độc lập để DBA/reviewer áp dụng **một lần trong
transaction**, sau khi xác minh đúng target và bảng chưa tồn tại. Câu CREATE
cố ý không dùng IF NOT EXISTS để không che schema drift. Chưa có phê duyệt hoặc
thao tác triển khai DB dùng chung/staging/production trong lượt này.
Phải áp dụng migration đã review trước khi bật BE có email runtime. PostgreSQL
integration bên dưới thực thi chính file SQL này trên cluster disposable.

## Cấu hình

Không lưu secret trong source hoặc tài liệu. Không đọc/in `.env` khi kiểm thử.
Entrypoint ứng dụng vẫn dùng cơ chế nạp env sẵn có của repo; các module email
chỉ nhận env/config do caller truyền vào.

| Biến | Giá trị / mặc định |
| --- | --- |
| `EMAIL_ENV` | `local`, `staging`, `production`; mặc định theo NODE_ENV |
| `SMTP_HOST` | Bắt buộc; local Mailpit: `127.0.0.1` |
| `SMTP_PORT` | 1025; provider thường dùng 587 hoặc 465 |
| `SMTP_SECURE` | Mặc định true cho port 465, false cho port khác |
| `SMTP_USER`, `SMTP_PASS` | Cùng có hoặc cùng không; bắt buộc staging/production |
| `SMTP_TIMEOUT_MS` | 15000; tối đa 120000; giới hạn toàn lần gửi |
| `MAIL_FROM` | Bắt buộc, một email hợp lệ, không display name |
| `EMAIL_APP_URL` | Origin ứng dụng tin cậy, không credentials/path/query/hash |
| `EMAIL_PAYLOAD_KEY` | Bắt buộc: 32 byte ngẫu nhiên, canonical Base64 |
| `MAIL_QUEUE_MAX_ATTEMPTS` | 3; từ 1 đến 20, gồm lần đầu và claim recovery |
| `MAIL_QUEUE_BASE_DELAY_MS` | 1000 |
| `MAIL_QUEUE_MAX_DELAY_MS` | 300000; không nhỏ hơn base |
| `MAIL_QUEUE_POLL_MS` | 1000 |
| `MAIL_QUEUE_BATCH_SIZE` | 10; tối đa 100; xử lý tuần tự |
| `MAIL_QUEUE_LEASE_MS` | 90000; phải >= SMTP timeout + 5000 |
| `MAIL_QUEUE_TTL_SECONDS` | 86400; caller phải chọn expiry không vượt ngưỡng này |
| `MAIL_QUEUE_RETENTION_SECONDS` | 604800; terminal metadata/idempotency retention |

Staging phải đặt `EMAIL_ENV=staging`, kể cả khi NODE_ENV dùng `production`.
Môi trường non-local bắt buộc HTTPS app origin; HTTP chỉ cho loopback local.
Port 465 không cho phép tắt implicit TLS. Không có tùy chọn bỏ kiểm tra cert.
Tạo/cấp key bằng secret manager ngoài luồng log; giữ key ổn định qua restart.
Envelope v1 chưa có keyring rotation: cần drain/scrub queue trước khi thay key;
key sai làm job failed với INVALID_PAYLOAD. Không in key để debug.

Template dựng CTA `/reset-password?token=...` và `/invitations/accept?token=...`
từ app origin, mã hóa query parameter, escape dữ liệu trong HTML. Đây là đường
dẫn CTA cho PBI-042/045 tích hợp sau, chưa phải FE route đã được nghiệm thu.

## Chạy local và kiểm chứng

Mailpit theo [hướng dẫn Docker chính thức](https://mailpit.axllent.org/docs/install/docker/):

```powershell
docker run --rm --name flowboard-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

SMTP local trỏ `127.0.0.1:1025`, không user/pass; UI `http://127.0.0.1:8025`.
Mailpit phải đang chạy và truy cập được cả SMTP trên port 1025 lẫn API trên
port 8025 trước khi chạy test `--mailpit`; launcher không khởi động Mailpit.
Chỉ dùng recipient/token tổng hợp, không đọc inbox chung hoặc dữ liệu thật.

Khi chạy API local, cần cấp `EMAIL_ENV=local`, `SMTP_HOST=127.0.0.1`,
`SMTP_PORT=1025`, `SMTP_SECURE=false`, không đặt `SMTP_USER`/`SMTP_PASS`,
`MAIL_FROM` là email hợp lệ và `EMAIL_APP_URL` là origin tin cậy (ví dụ
`http://127.0.0.1:5173`). `EMAIL_PAYLOAD_KEY` bắt buộc là 32 byte ngẫu nhiên
mã hóa canonical Base64, được cấp ngoài source/log và giữ ổn định qua restart.
Điều kiện staging/production, TLS, credential và queue bounds nằm ở phần Cấu hình.
Sau khi cấp đủ cấu hình và migration local đã được review:

```powershell
pnpm.cmd --filter @flowboard/api dev
# Hoặc build rồi start; worker nằm trong cùng process API, không có process thứ hai.
pnpm.cmd --filter @flowboard/api build
pnpm.cmd --filter @flowboard/api start
```

Worker chỉ start trong Fastify `onListen`. Attach trùng cùng app bị từ chối;
start trùng cùng worker không tạo timer thứ hai; poll không overlap. `onClose`
dừng timer, chờ job đang gửi rồi đóng SMTP, trước khi đóng pg.Pool. Dev reload
dừng process cũ qua lifecycle sẵn có; nhiều instance là consumer riêng an toàn
nhờ DB claim/lease, vẫn có rủi ro at-least-once nêu trên.

```powershell
# 59 unit/adapter/lifecycle test trong 6 suite, không cần DB hoặc Mailpit.
pnpm.cmd --filter @flowboard/api exec vitest run tests/email.test.ts tests/email.queue.test.ts tests/email.provider.test.ts tests/email.runtime.test.ts tests/email.qa.test.ts tests/email.qa.provider.test.ts
# 13 PostgreSQL integration test; launcher tự tạo cluster/DB disposable.
pnpm.cmd --filter @flowboard/api test:pbi041:local
# 2 Mailpit integration test, dùng DB disposable riêng và SMTP Mailpit thật.
pnpm.cmd --filter @flowboard/api test:pbi041:local --mailpit
pnpm.cmd --filter @flowboard/api typecheck
pnpm.cmd --filter @flowboard/api lint
pnpm.cmd --filter @flowboard/api build
git diff --check
```

Các lệnh chạy từ root repo; script và cú pháp tham số được đối chiếu trực tiếp
với `apps/api/package.json` và `apps/api/scripts/test-pbi041-local.ts`.
Chạy QA trong môi trường test sạch, không nạp `.env` hoặc kế thừa DB/credentials.
Không chạy test DB trực tiếp bằng cách trỏ vào DB dùng chung.

Launcher test cần PostgreSQL binaries, mặc định Windows
`C:/Program Files/PostgreSQL/18/bin`. Có thể truyền thư mục binary làm đối số.
Launcher không kế thừa database env/credentials; tự initdb trong thư mục temp,
chỉ bind loopback, chọn port mới, xác minh data_directory/cluster_name/actor,
tạo database UUID có marker rồi mới chạy test. Guard từ chối mọi fallback
DATABASE_URL/shared DB. Sau test luôn stop server và kiểm tra scope trước khi
xóa đúng thư mục temp của lần chạy. Không tự chạy suite DB trực tiếp trên DB
người dùng cung cấp. Lần đầu sandbox chặn pg_ctl; lần có quyền đã chạy thành công.

Không có `--mailpit`, launcher chọn `tests/email.postgres.test.ts`; có tham số
này, launcher chỉ chọn `tests/email.mailpit.test.ts`, không chạy lại 13 test DB.
Hai lệnh tạo hai cluster disposable độc lập. Test Mailpit tự tạo payload key
tạm trong bộ nhớ và dùng cấu hình local tổng hợp; không cần cấp secret hoặc
chạy API/FE. Worker thật được gọi bằng `runOnce()`, gửi qua Nodemailer tới
`127.0.0.1:1025`, rồi đối chiếu thư qua API `http://127.0.0.1:8025/api/v1`.
HTML/text, raw MIME và snapshot DB trước/sau được lưu dưới `.cache` (Git ignore).

## Bằng chứng và giới hạn bàn giao

- RED được ghi nhận trước implementation cho suite email/service và queue do
  module chưa có. Deadline force-close cũng có test RED trước khi sửa adapter.
- QA hoàn thành **15/15 TC Pass**, với **74 test PBI-041 Pass** duy nhất:
  59 unit/adapter/lifecycle + 13 PostgreSQL integration + 2 Mailpit integration.
  Một test có thể chứng minh nhiều TC, không cộng lại theo số TC. Báo cáo QA
  phân biệt bằng chứng mock/error injection, PostgreSQL thật và SMTP/Mailpit thật.
- 59 unit/SQL spy/provider/lifecycle test trong 6 suite dùng dữ liệu tổng hợp;
  phần sender mock không được coi là bằng chứng delivery thật.
- PostgreSQL 18.6 disposable: 13 test Pass, gồm schema/migration, dedupe/claim
  concurrent, SKIP LOCKED, lease recovery/stale fencing, expiry/exhaustion,
  không giữ DB lock lúc SMTP, bounded cleanup, retry có giới hạn và HTTP harness.
  Có kill consumer process sau claim thật; fast-forward lease trong DB disposable
  để kiểm chứng recovery. Cluster đã dừng và dọn đúng scope.
- Mailpit integration: 2 test Pass, đã nhận email Reset Password và Invitation
  thực tế qua luồng DB → worker → Nodemailer → SMTP → inbox Mailpit, không mock.
  Cả hai job từ pending/attempts=0 chuyển sang **sent, attempts=1**; payload và
  lease được xóa, last_error_code=null. Đã đối chiếu recipient, subject, HTML/text,
  UTF-8/tiếng Việt, Board/escaping, CTA và Message-ID khớp jobId qua API/raw MIME.
  Run ID `47d7a6f49cf2429b9389f5b1d969bd5f`, ngày 17/11/2026 (Asia/Saigon).
  Artifact: `.cache/qa-pbi041-mailpit-47d7a6f49cf2429b9389f5b1d969bd5f/`;
  metadata từng job và Mailpit ID nằm trong báo cáo QA. DB disposable đã dừng/dọn.
- API regression của lượt QA trước: **756 Pass, 0 Fail, 17 Skip** (773 test).
  17 Skip gồm 13 PostgreSQL PBI-041 được chạy riêng và 4 test PostgreSQL module
  khác; 59 email unit đã nằm trong 756 Pass. Không cộng trùng hoặc coi Skip là Pass.
  Log: `.cache/qa-pbi041-api.log`. Số liệu này thuộc lượt trước khi thêm 2 test
  Mailpit opt-in, không phải kết quả chạy lại toàn bộ API sau lượt Mailpit.
- BE typecheck, build, lint và `git diff --check` Pass theo bằng chứng QA đã có.
  Lint còn 4 warning có sẵn ngoài EmailService ở labels/authorization; không có
  warning email mới. Lượt Mailpit chạy lại typecheck/lint, giữ kết quả build trước đó.
- Chưa kiểm thử SMTP/TLS staging/production; lỗi 4xx/5xx, timeout, DNS và
  certificate mới được kiểm tra bằng mock/error injection và trạng thái DB thật.
- Chưa xác minh rendering trên email client thực tế hoặc UI Mailpit bằng trình
  duyệt. CTA đã được đối chiếu origin/path/token trong HTML và text, chưa thực thi
  CTA hoặc luồng nghiệp vụ PBI-042/045. HTTP harness chỉ xác nhận interface hạ tầng.
- Delivery là at-least-once, có thể gửi trùng nếu SMTP accept nhưng DB ack thất
  bại. Chưa kiểm thử crash sau SMTP acceptance thật; process test chỉ kill sau claim.
- Lifecycle drain có test Fastify close/unit, nhưng chưa kiểm thử dev reload hoặc
  server shutdown dưới network fault thật. Shutdown chưa có giới hạn chờ DB rõ
  ràng; SMTP có absolute deadline nhưng DB query treo có thể kéo dài thời gian dừng.
- Chưa có dashboard/exporter/cảnh báo backlog tích hợp. Structured events có
  sẵn để hệ thống vận hành tổng hợp; cần quan sát độ trễ pending khi triển khai.
  Key rotation, quyền đọc recipient plaintext và rollout migration cần review
  vận hành riêng. Dedupe hết hiệu lực khi terminal cleanup xóa hàng.
- Không chạy toàn bộ test monorepo; không tuyên bố nghiệm thu FE hoặc triển khai
  DB dùng chung/staging/production. Lỗi Activity phụ thuộc timing đã được đối chiếu
  với main và ghi riêng trong báo cáo QA; không sửa ngoài phạm vi PBI-041.

## Danh sách file thay đổi

Tổng cộng 31 file thuộc PBI-041: 5 file đã sửa và 26 file mới.

File đã sửa:

- `apps/api/index.ts`: validate email config và attach runtime, drain trước pool.
- `apps/api/src/db/schema.ts`: bổ sung bảng emailJobs.
- `apps/api/package.json`: Nodemailer (có sẵn TypeScript types, yêu cầu Node >=20)
  và script test disposable.
- `apps/api/tsconfig.scripts.json`: compile launcher/guard PBI-041.
- `pnpm-lock.yaml`: dependency Nodemailer và peer resolution của pnpm.

File mới:

- `apps/api/src/email/config.ts`
- `apps/api/src/email/contracts.ts`
- `apps/api/src/email/crypto.ts`
- `apps/api/src/email/validation.ts`
- `apps/api/src/email/templates.ts`
- `apps/api/src/email/service.ts`
- `apps/api/src/email/queue.ts`
- `apps/api/src/email/retry.ts`
- `apps/api/src/email/provider.ts`
- `apps/api/src/email/worker.ts`
- `apps/api/src/email/runtime.ts`
- `apps/api/drizzle/0007_email_jobs.sql`
- `apps/api/scripts/test-pbi041-local.ts`
- `apps/api/tests/email.fixture.ts`
- `apps/api/tests/email.test.ts`
- `apps/api/tests/email.queue.test.ts`
- `apps/api/tests/email.provider.test.ts`
- `apps/api/tests/email.runtime.test.ts`
- `apps/api/tests/email.qa.test.ts`
- `apps/api/tests/email.qa.provider.test.ts`
- `apps/api/tests/email.postgres.test.ts`
- `apps/api/tests/email.mailpit.test.ts`
- `apps/api/tests/email.crash.fixture.ts`
- `apps/api/tests/pbi041-disposable-guard.ts`
- `docs/pbi-041-email-service-be.md`
- `docs/qa-pbi-041-acceptance.md`

Các log, snapshot và thư tổng hợp dưới `.cache` chỉ là artifact QA local, được
Git ignore và không nằm trong danh sách file đưa vào PR.

Tham chiếu hành vi SMTP/TLS/timeout: [Nodemailer SMTP](https://nodemailer.com/smtp).
