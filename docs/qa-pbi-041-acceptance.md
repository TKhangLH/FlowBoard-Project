# QA nghiệm thu BE PBI-041 (#136)

Ngày: 17/11/2026 (Asia/Saigon). Nhánh: `feature/PBI-041-email-service-be`.
Nguồn đối chiếu: AGENTS.md, `PBI-041_Codex_input.md` mục 9,
`docs/features/email_service.feature`, `docs/pbi-041-email-service-be.md`.

**Kết luận: 15/15 TC Pass trong phạm vi và mức kiểm thử nêu trong bảng.**
TC-01/02/15 đã được gỡ Blocked bằng hai email nhận thật qua SMTP vào Mailpit,
đối chiếu DB disposable trong cùng lượt chạy. Không phát hiện lỗi production
trong lượt tiếp tục; hai lỗi harness mới và lỗi sandbox được ghi nhận bên dưới.
Kết quả không bao gồm nghiệm thu API nghiệp vụ PBI-042/045, CTA FE, provider
staging/production hoặc các giới hạn vận hành còn lại. Không coi mock SMTP là delivery thật.

## Kiểm kê và cách đếm

| Test file | Có trước lượt QA | Bổ sung | Hiện tại |
| --- | ---: | ---: | ---: |
| `email.test.ts` | 13 | 0 | 13 |
| `email.queue.test.ts` | 3 | 0 | 3 |
| `email.provider.test.ts` | 3 | 0 | 3 |
| `email.runtime.test.ts` | 2 | 0 | 2 |
| `email.qa.test.ts` | 34 | 0 | 34 |
| `email.qa.provider.test.ts` | 4 | 0 | 4 |
| `email.postgres.test.ts` | 8 | 5 | 13 |
| `email.mailpit.test.ts` | 0 | 2 | 2 |
| **Tổng PBI-041 duy nhất** | **67** | **7** | **74** |

59 unit/adapter/lifecycle + 13 PostgreSQL + 2 Mailpit/PostgreSQL = 74 test duy nhất,
đều có bằng chứng Pass. Lượt tiếp tục chỉ chạy lại 2 test Mailpit và các kiểm tra
typecheck/lint; kết quả 72 test và build trước đó được giữ từ lượt QA trước.
Một test có thể cung cấp bằng chứng cho nhiều TC; không cộng lại test đó theo số TC.
Hai biến thể `sent`/`failed` của test retry PostgreSQL được Vitest tính là hai test.
`email.crash.fixture.ts` là tiến trình hỗ trợ, không phải test bổ sung thứ sáu.

Trong lượt QA trước, toàn bộ suite mặc định API chạy bằng CLI/filters của `package.json`, với child
environment chỉ gồm NODE_ENV=test và các biến hệ thống cần cho Node/Windows;
không kế thừa DB/credentials hoặc nạp `.env`:

- 756 Pass, 0 Fail, 17 Skip, tổng 773 test được khám phá.
- 17 Skip gồm 13 PostgreSQL PBI-041 được chạy riêng và 4 PostgreSQL của module khác.
- 59 email unit đã nằm trong 756 Pass; không cộng thêm 59 lần nữa.
- Log đầy đủ tại `C:/FlowBoard-Project/.cache/qa-pbi041-api.log` (artifact QA local).

## Bằng chứng chạy

- **U**: 6 suite email unit/SQL spy/provider mock/lifecycle, 59/59 Pass.
- **D**: `pnpm.cmd --filter @flowboard/api test:pbi041:local`, PostgreSQL 18.6,
  13/13 Pass. Launcher xác minh loopback/data_directory/cluster_name/actor,
  tạo DB UUID và marker riêng rồi mới áp dụng SQL 0007. Cluster đã dừng và
  thư mục temp đã được kiểm tra scope rồi dọn. Không sử dụng DB chung.
- **M**: `pnpm.cmd --filter @flowboard/api test:pbi041:local --mailpit`, 2/2 Pass
  với PostgreSQL 18.6 disposable và SMTP Mailpit thật. Run ID
  `47d7a6f49cf2429b9389f5b1d969bd5f`, 13:37:15 ngày 17/11/2026 (Asia/Saigon).
  Đã đối chiếu inbox qua API, raw MIME và DB; cluster đã dừng và dọn sạch.
- **C**: BE typecheck, lint, build, `git diff --check` Pass. Lint còn 4 warning
  có sẵn ở labels và authorization; không có warning email mới.

## Bảng nghiệm thu 15 test case

Đường dẫn test dưới bảng đều nằm trong `apps/api/tests/`. Pass của HTTP harness
chỉ xác nhận interface hạ tầng PBI-041; chưa xác nhận API nghiệp vụ PBI-042/045.

| TC-ID | Điều kiện kiểm thử | Kết quả mong đợi | Test tương ứng | Kết quả | Bằng chứng / giới hạn |
| --- | --- | --- | --- | --- | --- |
| TC-01 | Enqueue reset hợp lệ, worker gửi qua Mailpit | Job pending; đúng recipient, subject/template; inbox thật nhận được | `email.test.ts`; `email.provider.test.ts`; M: `email.mailpit.test.ts` reset_password | **Pass** | M: DB pending/0 → sent/1; đúng recipient/subject/HTML/text; Mailpit nhận 1 thư thật, Message-ID khớp jobId |
| TC-02 | Invitation có Board và người nhận hợp lệ | Nội dung tiếng Việt/Board/CTA đúng; inbox Mailpit nhận được | `email.qa.test.ts`; M: `email.mailpit.test.ts` invitation | **Pass** | M: inbox thật đúng Board tiếng Việt, escape HTML, CTA, recipient và subject; DB sent/1 |
| TC-03 | Render template với dữ liệu HTML và token đặc biệt | UTF-8/tiếng Việt, escaping, footer, text/plain, CTA đúng | `email.test.ts`: `renders both templates…`; `email.qa.test.ts`: `encodes a token…` | **Pass** | U: assertions trên HTML/text sinh ra và review template; M xác nhận nội dung sau SMTP và MIME UTF-8, chưa kiểm tra hiển thị bằng trình duyệt/email client |
| TC-04 | HTTP harness gọi service với DB thật, sender bị giữ pending | HTTP 202 accepted sau DB insert, trước khi sender hoàn tất | D: `TC-04: HTTP test harness returns accepted…` | **Pass** | HTTP inject trả accepted trong khi DB processing; sau giải phóng sender DB sent. Route chỉ nằm trong test |
| TC-05 | Email sai định dạng/header injection | Reject trước repository enqueue; không gửi | `email.test.ts`: `validates before queue writes…`; `email.qa.test.ts`: `rejects recipient header injection…` | **Pass** | U: repository không được gọi; không có job để worker gửi |
| TC-06 | Thiếu/sai SMTP/env, downgrade TLS | Fail-fast; thông báo không chứa credentials | `email.test.ts`: config; `email.qa.test.ts`: 9 cấu hình từ chối; provider QA | **Pass** | U: local 1025, staging STARTTLS, production 465, credentials, URL, key/lease bounds. Không xác nhận provider thật |
| TC-07 | Sender tạm thời lỗi 451, DNS bị bọc EDNS | Retry hữu hạn, lịch backoff+jitter đúng, API không bị giữ | `email.test.ts`: fake timers; `email.qa.test.ts`: jitter/DNS; D: `persists bounded retry schedule…` | **Pass** | U + D: lần đầu pending, attempts=1, next_attempt_at đúng +1125ms với jitter cố định; không claim trước hạn; lần sau sent. Sender lỗi được inject, không phải SMTP server lỗi thật |
| TC-08 | Lỗi vĩnh viễn hoặc hết maxAttempts | Failed, code an toàn, dừng retry | U: 550/EAUTH/EENVELOPE/EMESSAGE, TLS expired; D: biến thể terminal failed | **Pass** | D: attempts=2, status failed, payload/lease được xóa; không có lần gửi thứ ba. Không xác nhận TLS server thật |
| TC-09 | Hai consumer tranh cùng một job trong PostgreSQL | Chỉ một claim thành công; không giữ transaction lúc SMTP | D: `only one of two concurrent consumers…`, `skips rows locked…`, `does not retain a database lock…` | **Pass** | D: Promise.all hai claim chỉ có một job; SKIP LOCKED và NOWAIT trong sender xác minh khóa được giải phóng |
| TC-10 | Consumer process chết sau claim | Job tồn tại; lease hết hạn được recover; consumer mới nhận lại; stale owner không ghi đè | D: `recovers…consumer process is killed…`, `recovers an expired lease…`; U: `may resend…` | **Pass** | Process con claim rồi bị SIGKILL thật; fast-forward locked_until trong DB disposable, recovery và worker mới hoàn tất attempts=2. Chưa kill sau SMTP acceptance thật |
| TC-11 | Hai enqueue đồng thời cùng idempotency key | Cùng jobId; đúng một hàng DB | D: `deduplicates concurrent enqueue…` | **Pass** | DB unique + concurrent insert; ciphertext không chứa token fixture |
| TC-12 | HTTP harness lỗi sau khi DB đã nhận job, gọi lại cùng sự kiện | HTTP lỗi không báo sent; job pending; không enqueue trùng | D: `TC-12: HTTP error after enqueue…` | **Pass** | Hai PATCH test trả 500, DB vẫn một pending job attempts=0; không lộ token trong response. Chưa có route nghiệp vụ thật |
| TC-13 | Job reset hết hạn khi chờ hoặc ngay trước SMTP | Không gọi sender; failed EXPIRED; xóa payload | D: `expires jobs without SMTP…`; U: `does not schedule…expiry`, `rechecks expiry…` | **Pass** | U + D: không gửi expired job, không retry tại/vượt expiry. Mốc DB expiry được điều khiển trong DB disposable |
| TC-14 | Storage/log có dữ liệu nhạy cảm hoặc bị tamper | AES-256-GCM, AAD, ciphertext; không lộ token/password/HTML | U: crypto/AAD/native Node decrypt, `redacts nested…`; D: ciphertext và terminal scrub | **Pass** | Nonce/tag/giải mã độc lập, tamper bị từ chối; log chỉ safe codes. Recipient còn plaintext theo thiết kế; quyền DB chưa được kiểm toán trên môi trường triển khai |
| TC-15 | DB → worker → SMTP → inbox Mailpit, cả reset/invitation | Recipient/subject/HTML/text/tiếng Việt/CTA đúng; DB sent | M: `email.mailpit.test.ts`, 2/2 Pass | **Pass** | Queue/service/worker/Nodemailer thật, không mock; Mailpit API/raw MIME xác nhận cả hai thư; DB sent/1, payload/lease null; CTA HTML/text khớp origin/path/token |

## Lượt tiếp tục với Mailpit local — 17/11/2026

- SMTP `127.0.0.1:1025`: TCP thành công, banner `220 Bhtam Mailpit ESMTP Service ready`.
- API `http://127.0.0.1:8025/api/v1/search` trả HTTP 200 khi truy vấn riêng
  recipient tổng hợp `pbi041-probe-no-mail@example.invalid`, không có thư khớp.
  Không đọc danh sách inbox chung hoặc thư/dữ liệu thật. Chưa kiểm tra UI bằng trình duyệt.
- Thêm test opt-in `apps/api/tests/email.mailpit.test.ts` và tùy chọn `--mailpit`
  trong launcher disposable. Lệnh: `pnpm.cmd --filter @flowboard/api test:pbi041:local --mailpit`.
  Test dùng queue/service/worker/Nodemailer thật, không mock; lượt cuối hoàn tất toàn luồng.
- Lượt sandbox lỗi `pg_ctl: could not create restricted token: error code 87`.
  Lượt có quyền chạy PostgreSQL 18.6 disposable thành công; launcher xác minh
  loopback/port/data_directory/cluster_name/actor và DB UUID/marker trước mutation.
  Cả hai lượt đã xác nhận dừng cluster và dọn đúng thư mục temp. Không dùng DB chung,
  không đọc `.env`, không kế thừa database credentials.
- Run ID `af474af789df440d8e2aa5616524d0c2`: hai test mới đều bị
  `Invalid email command` trước enqueue vì token fixture có khoảng trắng.
  `src/email/validation.ts` cấm whitespace trong token. Đây là lỗi fixture QA mới,
  không phải bằng chứng lỗi production; không tính hai test này vào 72 test Pass cũ.
  Thư mục `.cache/qa-pbi041-mailpit-af474af789df440d8e2aa5616524d0c2/` được tạo
  nhưng chưa có artifact delivery. Theo AGENTS.md, đã giải thích và đang chờ
  duyệt sửa fixture tại thời điểm đó; chưa hạ assertion hoặc sửa production code.
- Người dùng đã duyệt bỏ khoảng trắng khỏi token fixture. Lượt tiếp theo, run ID
  `29591b0e482041f986cca2f306f1b1c7`, đã qua validation và enqueue cả hai job.
  Hai test dừng trước worker ở truy vấn QA `SELECT ... type ...` với lỗi
  `column "type" does not exist`: migration dùng `job_type`, repository dùng
  `job_type AS "type"`. Đây là lỗi mapping của harness mới, chưa phải lỗi
  production. Người dùng đã duyệt sửa hai truy vấn thành `job_type AS type`, giữ
  nguyên assertions. Cluster của lượt này cũng đã dừng và dọn sạch.
- Lỗi kiểu discriminated union trong harness mới đã được sửa; BE typecheck Pass.
  Lint Pass với 4 warning cũ ngoài email; `git diff --check` Pass.
- Lượt cuối run ID `47d7a6f49cf2429b9389f5b1d969bd5f`: **2/2 test Pass**, TC-01/02/15
  chuyển Pass theo bằng chứng dưới đây. Không sửa production code, commit, push hoặc mở PR.

### Đối chiếu hai email thực nhận

Artifact local: `.cache/qa-pbi041-mailpit-47d7a6f49cf2429b9389f5b1d969bd5f/`.
Mỗi loại có `.json` (snapshot DB trước/sau và metadata Mailpit), `.eml` (raw MIME),
`.html` và `.txt` lấy từ email thực nhận. Không lưu key; token chỉ là fixture tổng hợp.

| Đối chiếu | Reset Password | Invitation |
| --- | --- | --- |
| Job ID | `62d2e51e-5df1-40ed-8041-478143e36b8c` | `a51df404-fbee-4d8c-bc4d-f397a9accb5e` |
| Mailpit ID | `6ElG9t7JcEvPfzy4vIU19T` | `0EM8g911bE0HbJmL6vJFrO` |
| Recipient | `pbi041-reset_password-47d7a6f49cf2429b9389f5b1d969bd5f@example.invalid` | `pbi041-invitation-47d7a6f49cf2429b9389f5b1d969bd5f@example.invalid` |
| Subject | Đặt lại mật khẩu FlowBoard | Lời mời tham gia Board trên FlowBoard |
| CTA path | `/reset-password` | `/invitations/accept` |
| DB trước worker | pending, attempts=0, ciphertext có dữ liệu | pending, attempts=0, ciphertext có dữ liệu |
| DB sau SMTP | sent, attempts=1, last_error_code=null | sent, attempts=1, last_error_code=null |
| Payload/lease sau gửi | payload_ciphertext/locked_by/locked_until đều null | payload_ciphertext/locked_by/locked_until đều null |

- Trước gửi, truy vấn `to:<recipient riêng của run>` không có thư; sau worker
  mỗi recipient có đúng một thư. Sender cả hai là `flowboard-qa@example.invalid`.
- `Message-ID` trong Mailpit và raw MIME đều khớp `<jobId@127.0.0.1>`.
- MIME là multipart/alternative với text/plain và text/html, charset UTF-8.
  Subject, lời chào, CTA, expiry và footer tiếng Việt đúng; không có ký tự thay thế U+FFFD.
- Board tổng hợp `Kế hoạch tiếng Việt & <QA> "Tháng 11"` giữ nguyên trong text,
  escape `&`, `<`, `>`, dấu nháy trong HTML. Không có thẻ `<QA>` bị chèn.
- CTA HTML và text trùng nhau, origin `http://127.0.0.1:5173`, path đúng loại email,
  query token giải mã khớp fixture có các ký tự `+/=&?`. Không mở CTA để kết luận
  route FE/nghiệp vụ đã hoạt động. Không kiểm tra rendering bằng email client thật.
- Các lỗi của lượt thử trước là lỗi harness/setup đã được phân biệt rõ; không
  thay đổi kỳ vọng test hoặc sửa production code để kết luận Pass.

## Môi trường Mailpit thực tế

Kiểm tra trong lượt QA trước (lịch sử; tình trạng mới xem phần tiếp tục phía trên):

- `Get-Command mailpit,docker`: không tìm thấy cả hai trên PATH.
- Không tìm thấy process tên mailpit, không có file mailpit trong repo.
- Không có binary tại `C:/tools/mailpit.exe`, `C:/tools/mailpit/mailpit.exe`,
  `C:/Program Files/Mailpit/mailpit.exe`, `C:/Users/huuta/Downloads/mailpit.exe`.
- TCP connect `127.0.0.1:1025` và `127.0.0.1:8025`: đều ECONNREFUSED.

Kết luận chính xác là **không có Mailpit khả dụng trong các vị trí/service đã
kiểm tra**, không phải khẳng định đã tìm toàn bộ ổ đĩa. Không cài phần mềm,
không đổi qua dịch vụ SMTP khác, không đọc inbox/dữ liệu thật. Không có email
reset/invitation thực tế hoặc trạng thái sent qua Mailpit để báo cáo.

Yêu cầu Mailpit của lượt trước đã được đáp ứng trong lượt tiếp tục; bằng chứng
inbox/jobId/Message-ID/status/attempts hiện nằm ở phần đối chiếu phía trên.

## Đối chiếu lỗi Activity với main

Không checkout main hoặc thay đổi source hiện tại. Trích xuất có chọn lọc các Git
blob source/config/test của main, tuyệt đối không trích `.env`, vào snapshot QA
riêng. Dependencies dùng canonical paths tới cùng các package đã cài; chạy cùng
Node v22.20.0, Vitest 3.2.7 và environment allowlist, cùng lệnh:

`vitest run tests/activity.routes.integration.test.ts`

- main commit: `0ce77a58bd20803ea7e939c0b0e8b6da0f824f85`.
- Snapshot hợp lệ: `C:/FlowBoard-Project/.cache/qa-pbi041-main-GmFRDD`.
- `comparison.json` và `activity-main-{1,2,3}.log`, `activity-feature-{1,2,3}.log`
  được giữ trong snapshot để kiểm tra bằng chứng local.
- Test Activity, activity.repository.ts, activity.service.ts và app.ts giống
  nhau giữa snapshot main và feature (SHA-256 sau chuẩn hóa CRLF/LF).
- Main: 3/3 lượt Scenario 6 fail; lượt 2 và 3 tái hiện đúng
  `expected 'CARD_RENAMED' to be 'CARD_MOVED'` tại dòng 352.
- Feature: 3/3 lượt chạy riêng pass; toàn bộ unit API trong lượt hiện tại cũng
  pass. Việc pass này không xóa bằng chứng flaky từ các lượt trước.
- Lần thử snapshot đầu (`…-fa2qa8`) không resolve được pnpm fastify do junction
  directory; đó là lỗi setup QA, không phải test Activity. Lượt này không dùng
  để kết luận sản phẩm. Đã sửa setup bằng junction từng canonical package rồi
  chạy lại cả main/feature trong điều kiện tương đương như trên.

**Ghi nhận lỗi có sẵn, phụ thuộc timing, không sửa trong PBI-041.** Phân tích source:
fixture `advanceTime()` chỉ điều khiển clock riêng; route rename/move không truyền
createdAt vào Activity service; memory repository dùng `new Date()` thật. Các
event có thể trùng millisecond, sort chỉ theo createdAt nên giữ thứ tự chèn khi
bằng thời gian. Đây là nguyên nhân phù hợp với các mismatch thứ tự đã quan sát.
Cần review riêng việc clock injection và thứ tự khi timestamp bằng nhau; không
tự sửa test/expectation hoặc mã Activity để làm suite xanh.

## Rủi ro và phần chưa được chứng minh

- Mới kiểm chứng SMTP local không auth và nội dung thực nhận qua Mailpit API/raw
  MIME; chưa kiểm tra UI bằng trình duyệt hoặc rendering Outlook/Gmail/mobile.
  Worker được gọi `runOnce()` trên module thật; không chạy API entrypoint/dev reload
  hoặc route reset/invitation PBI-042/045; CTA chỉ đối chiếu URL, chưa thực thi nghiệp vụ.
- SMTP lỗi 4xx/5xx, timeout, DNS và certificate đã được kiểm tra bằng mock/error
  injection và trạng thái DB thật; chưa được kiểm tra bằng SMTP/TLS server thật.
- At-least-once là quyết định thiết kế: SMTP accept rồi worker chết trước DB ack
  có thể gửi trùng. Unit test mô hình hóa lost acknowledgement + resend; process
  test mới chỉ kill sau claim, trước SMTP. Chưa có kill sau Mailpit acceptance thật.
- Shutdown drain DB/sender, timer và chống duplicate worker đã có unit/lifecycle
  tests; chưa có vòng dev reload hoặc server shutdown dưới network fault thật.
- Worker stop không có giới hạn chờ DB rõ ràng; SMTP có absolute deadline, DB
  query treo có thể kéo dài shutdown. Không sửa ngoài phạm vi QA.
- Dedupe hết hiệu lực sau terminal cleanup. Keyring rotation, backlog alert/exporter,
  quyền đọc recipient plaintext và rollout migration cần review vận hành riêng.
- Migration 0007 vẫn chưa được triển khai DB chung; runner baseline hiện không
  tự áp dụng file này. Không có thay đổi migration/production/BDD/FE trong QA.

## Thay đổi của lượt QA

- Sửa `apps/api/tests/email.postgres.test.ts`: chỉ thêm 5 test; không đổi kỳ vọng cũ.
- Thêm `apps/api/tests/email.crash.fixture.ts`: consumer chỉ dành cho disposable DB.
- Lượt Mailpit: thêm `apps/api/tests/email.mailpit.test.ts` (2 test thực, opt-in),
  thêm tùy chọn `--mailpit` cho `apps/api/scripts/test-pbi041-local.ts`; không đổi
  đường chạy 13 test PostgreSQL mặc định hoặc kỳ vọng của test cũ.
- Thêm báo cáo này. Các script/snapshot/log dưới `.cache` là artifact QA local,
  không phải code sản phẩm hoặc thay đổi nhánh main.

Chưa commit, push hoặc mở PR. Ba TC Mailpit đã hoàn tất; 15 TC Pass chỉ có giá trị
trong phạm vi bằng chứng/giới hạn nêu trên, không đồng nghĩa xác nhận rollout
production hoặc nghiệm thu các PBI nghiệp vụ phụ thuộc.
