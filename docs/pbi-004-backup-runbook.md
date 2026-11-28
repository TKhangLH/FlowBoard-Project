# PBI-004 — PostgreSQL backup và bàn giao PBI-036

Triển khai backend/DevOps trên nhánh `feature/PBI-004-backup-be`. Chưa commit,
push, mở PR hoặc chạy tài nguyên dùng chung/Production. Brief ngày 25/11/2026 là
contract triển khai; chưa đọc được Issue #38 để đối chiếu độc lập.

## Thiết kế thực tế

- CLI: `pnpm --filter @flowboard/api build`, rồi `pnpm --filter @flowboard/api backup`.
  Không nạp dotenv; chỉ nhận cấu hình do môi trường vận hành cấp.
- Supabase Storage REST theo provider attachments hiện có, nhưng bắt buộc bucket khác.
  `GET bucket` phải xác nhận `public: false` trước kết nối DB.
- PostgreSQL client 18 được workflow cài rõ phiên bản major. Runtime kiểm tra major
  client >= server, kết nối bằng libpq với read-only và connect timeout 15 giây.
  Credential nằm trong environment của tiến trình con, không nằm trong argv.
- `pg_dump -Fc` (timeout 10 phút), file > 0, `pg_restore --list` (1 phút), SHA-256.
  Custom archive đã nén mặc định; không gzip thêm.
- Key: `<prefix>/<prod|staging>/flowboard_<environment>_<UTC>_run-<id>_attempt-<attempt>.dump`.
  Timestamp có độ chính xác giây; run/attempt chống trùng khi rerun GitHub Actions.
- POST không upsert. Timeout/429/5xx retry hữu hạn, tối đa 3 lần; trước mỗi lần
  upload đọc trạng thái remote. Object đã tồn tại chỉ được chấp nhận nếu bytes/hash
  trùng. Object khác nội dung làm run thất bại, không ghi đè.
- HEAD kiểm tra size, GET tải lại và đối chiếu hash (không dùng ETag làm SHA-256).
  Chỉ sau đó ghi và đọc lại sidecar `<key>.verified.json`. Manifest version 1 chứa
  key, bytes, hash, format, encrypted=false, status=verified; không chứa DB URL/PII.
- List theo prefix với name ascending, limit 100, lấy mọi trang trước khi xóa.
  Trang sai cấu trúc/trùng tên/lỗi hoặc vượt 100.000 entries làm run thất bại.
  Chỉ archive đúng tên, ngày UTC hợp lệ, có manifest hợp lệ và HEAD đúng size được
  tính vào retention. Manifest không tính là một backup. Bản unverified để nguyên
  cho người vận hành kiểm tra, không tự xóa.
- Sort timestamp, run ID dạng số, attempt dạng số, key giảm dần; giữ N mặc định 3.
  Bản mới bắt buộc nằm trong tập giữ. Xóa tuần tự archive, xác nhận 404, rồi xóa
  sidecar. Xóa lỗi dừng ngay và báo FAILED; bản mới vẫn giữ nguyên.
- Thư mục OS temp tạo riêng, mode 0700/file 0600; cleanup trong finally, kiểm tra
  canonical path trước recursive delete. Không upload Actions artifact hay lưu dump
  vào repository. Runner mất điện/kill cưỡng bức cần dựa thêm vào runner dùng một lần.
- CLI chỉ ghi mã stage/error an toàn, run ID, environment và số liệu/hash. Không
  ghi raw CLI/HTTP errors, tên bucket, endpoint, signed URL hoặc nội dung dump.

## Cấu hình Lead cấp qua GitHub Environments

Tạo Environment `staging` và `prod`; cấu hình reviewer và chỉ cho phép default
branch. Workflow cũng tự kiểm tra ref default branch trước khi nhận secrets.
Không chạy workflow backup trên push/PR. Hai Repository Variables
`BACKUP_STAGING_ENABLED` và `BACKUP_PRODUCTION_ENABLED` điều khiển độc lập;
chỉ nhận `true`/`false`, thiếu hoặc rỗng mặc định `false`. Cờ cũ `BACKUP_ENABLED`
không còn được dùng. Environment không nên tự tạo từ lần chạy
đầu tiên mà chưa có protection. Manual mặc định staging; lịch mặc định prod.

| Tên | Nguồn | Contract |
| --- | --- | --- |
| BACKUP_STAGING_ENABLED | Repository Variable | `true` cho phép manual Staging sau phê duyệt; mặc định OFF |
| BACKUP_PRODUCTION_ENABLED | Repository Variable | Mặc định OFF; giữ `false` trong đợt sửa PR này |
| BACKUP_DB_URL | Environment Secret | PostgreSQL URI, tài khoản đọc đủ quyền dump |
| BACKUP_STORAGE_ENDPOINT | Environment Variable | HTTPS origin Supabase đã được xác nhận |
| BACKUP_STORAGE_TOKEN | Environment Secret | Token do Lead cấp, không tự tái sử dụng secret attachments |
| BACKUP_STORAGE_BUCKET | Environment Variable | Bucket private chuyên dụng, chỉ ký tự chữ/số/`_`/`-` |
| ATTACHMENT_BUCKET | Environment Variable | Bắt buộc biết tên để chặn trùng bucket |
| BACKUP_STORAGE_PREFIX | Environment Variable | Ví dụ minh họa `database-backups`; không rỗng, không `/`, `..` |
| BACKUP_RETENTION_COUNT | Environment Variable | Số nguyên dương an toàn, mặc định 3 |
| BACKUP_ALERT_WEBHOOK | Environment Secret | HTTPS receiver do Lead chỉ định; bắt buộc để nhận cảnh báo setup; CLI giữ contract `{text: status}` |
| BACKUP_PG_BIN | Workflow cố định | `/usr/lib/postgresql/18/bin` |
| GITHUB_RUN_ID / GITHUB_RUN_ATTEMPT | GitHub tự cấp | Chỉ chữ số; CLI local QA tự sinh giá trị giả |

### Khóa Supabase Storage mới và legacy

`BACKUP_STORAGE_TOKEN` hỗ trợ khóa backend mới có prefix `sb_secret_` và khóa
legacy theo contract hiện có. Với khóa mới, adapter chỉ gửi giá trị qua header
`apikey`; **không gửi `Authorization: Bearer sb_secret_...`** vì khóa mới không
phải JWT. Với legacy, tiếp tục gửi cả `apikey` và `Authorization: Bearer`.
Một hàm tạo header dùng chung cho mọi request backup, gồm GET bucket private,
HEAD object, info probe khi HEAD trả 400, POST upload/manifest, GET download,
POST list và DELETE archive/manifest. Các header content-type và x-upsert vẫn giữ.

Lead lưu khóa được duyệt vào Environment Secret `BACKUP_STORAGE_TOKEN` của
`staging`, cùng `BACKUP_DB_URL` và `BACKUP_ALERT_WEBHOOK`. Đặt endpoint, bucket
backup private riêng, attachment bucket và prefix trong Variables của Environment
đó theo bảng trên. Không đặt credential Production cùng tên ở cấp repo/org để
tránh kế thừa khi Staging thiếu secret. Không paste khóa vào chat, source, log hoặc
runbook; không cần đổi tên biến khi chuyển từ legacy sang khóa mới.

Khóa mới không làm thay đổi yêu cầu bucket private, object scope hay quyền phía
server. HTTP 404 ở bước kiểm tra tồn tại cho phép upload không upsert; 404 khi
download/verify là lỗi. Info probe chỉ xác nhận missing với mã not-found rõ ràng;
401/403 được báo đúng mã, không coi là missing, không retry hay upload.
Chưa kiểm chứng khóa thật/provider thật trong đợt local này.

Nguồn: [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

Chỉ hỗ trợ query DB URL `sslmode` và `connect_timeout`; kết nối thật cần chọn
SSL phù hợp (ưu tiên verify-full với CA được runner tin cậy), kiểm tra endpoint
IPv4/IPv6/direct hoặc session pooler. Không dùng transaction pooler khi chưa xác
nhận khả năng dump. Không suy đoán endpoint từ hostname hay URL attachments.

Token service-role Supabase có quyền rộng; Lead phải duyệt mô hình quyền thực tế.
Ưu tiên project backup riêng và credential/RLS chỉ cho read/write/list/delete
bucket/prefix backup. Code chặn scope không thay thế quyền phía server. Nếu cần
tách hạ tầng khỏi project DB nguồn, cấp endpoint của project backup riêng.

Archive/remote download hiện được giữ trong RAM; kiểm tra dung lượng DB, RAM runner,
giới hạn standard-upload và quota bucket trước bật thật. Cần task tiếp theo cho
streaming/resumable nếu vượt khả năng standard upload. Không retry lỗi quyền/format.

Chưa triển khai mã hóa client vì chưa có key management được duyệt. Nếu cấp
`BACKUP_ENCRYPTION_KEY_REF`, preflight **fail** thay vì âm thầm upload plaintext.
Lead xác nhận chính sách TLS/encryption-at-rest và nhu cầu mã hóa tại nguồn;
nếu bắt buộc client encryption, phải hoàn thiện adapter encryption trước bật.

## Vận hành và cảnh báo

Cron `17 19 * * *` UTC, tương đương **02:17 hôm sau tại Việt Nam**, mỗi ngày.
GitHub có thể trì hoãn lịch. Schedule chỉ có hiệu lực khi workflow ở default branch;
không coi PR hoặc YAML local là bằng chứng cron đã chạy thật.

Actions → PostgreSQL private backup → Run workflow → chọn Environment đã duyệt.
Giữ `cancel-in-progress: false`, concurrency `database-backup-<environment>` để
manual và cron không chạy retention song song. Không chạy CLI ngoài khóa này đối
với cùng prefix. Không đổi prefix/bucket của run đang hoạt động.

Thành công có summary SUCCESS, size/hash, số giữ/xóa. Stage lỗi:
CONFIGURATION, PRECHECK, DUMP, VALIDATION, UPLOAD, VERIFY, RETENTION, CLEANUP.
Mọi lỗi thiết yếu trả exit != 0. Job đỏ và summary luôn là kênh quan sát chính.

### Bằng chứng snapshot Staging cho PBI-036

Trong **Actions → PostgreSQL private backup → lượt Staging thành công → Summary**,
lấy dòng `SNAPSHOT_EVIDENCE`. Đối chiếu `archiveKey` và `sha256` với bản
`.verified.json` của đúng archive. Dòng này còn ghi link lượt chạy, mã lượt,
lần thử và số bản ghi nguồn của `users`, `workspaces`, `boards`, `cards`.
Các số này được lấy trực tiếp từ nguồn trong transaction chỉ đọc, dùng chung
snapshot đã export với `pg_dump`. Các lượt cũ thiếu dòng này cần một backup mới
để có số đếm cùng snapshot.

`vault_has_rows` là `true` nếu Vault có bản ghi, `false` nếu bảng trống
hoặc không tồn tại, và `UNKNOWN` nếu role backup không thể xác định an toàn.
Khi giá trị là `true` hoặc `UNKNOWN`, cần chốt phương án Vault trước khi
duyệt restore thật. Dòng bằng chứng chỉ ghi trạng thái hiện diện của dữ liệu
Vault. Manifest v1 và retention tiếp tục dùng định dạng hiện hành.
Webhook cấu hình thì CLI gửi cảnh báo lỗi backup; webhook lỗi không che lỗi gốc.
Step cuối `if: failure()` chạy script Node chuẩn `.github/scripts/backup-workflow.mjs`
để báo lỗi trước CLI, không cần pnpm dependencies, API build hay PostgreSQL client.
Các bước theo dõi: pnpm setup, Node setup, dependency install (`dependencies`),
API build (`build`), PostgreSQL client install/version (`postgres`). Checkout lỗi
có thể khiến script không tồn tại; không bảo đảm webhook cho lỗi checkout.
CLI sở hữu cảnh báo khi `runner` failure; script bỏ qua để tránh gửi trùng.
Không dùng `continue-on-error`: step gốc vẫn FAILED, kể cả webhook gửi thành công.
Thiếu/sai webhook báo `FAILED WORKFLOW NOTIFY_CONFIGURATION`; HTTP không 2xx,
network/timeout báo `FAILED WORKFLOW NOTIFY_FAILED`, không in raw error hoặc URL.
POST timeout 10 giây, cấm redirect, không retry để tránh gửi trùng khi kết quả mơ hồ.
Workflow bị hủy cưỡng bức cần theo dõi trực tiếp trong Actions.

### Cấu hình và xác nhận cảnh báo tới người trực

Lead cung cấp HTTPS receiver và người trực cho từng GitHub Environment; lưu URL
vào Environment Secret `BACKUP_ALERT_WEBHOOK`, không hardcode người nhận/token.
Adapter email nghiệp vụ hiện có phụ thuộc API/dependencies và dữ liệu ứng dụng;
không dùng cho lỗi setup. Receiver phải chấp nhận JSON có `text`; cảnh báo setup
có thêm `status=FAILED`, `environment` (`staging`/`prod`), `workflow`, `job`,
`failedStep`, `occurredAt` (UTC ISO), `runUrl`. CLI giữ payload hiện có.
Nếu receiver cần định dạng riêng, Lead cung cấp gateway chuyển đổi phù hợp.

Trên Staging được duyệt, gây lỗi setup có kiểm soát ở từng bước install/build/PG,
ghi run URL, thời gian UTC, bước thất bại, job FAILED và log tiếp nhận đã che thông
tin nhạy cảm. Người trực xác nhận đã nhận đúng run URL/thời gian; HTTP 2xx chỉ là
bằng chứng receiver chấp nhận, chưa chứng minh người trực nhận. Khôi phục workflow
bình thường sau thử nghiệm. Không commit/push thay đổi gây lỗi trong đợt local này.
Chưa có kênh/quyền đã xác minh: kiểm chứng Staging và người nhận thật **BLOCKED**.

### Bật Staging, giữ Production OFF và tắt toàn bộ

1. Lead tạo sẵn Environment `staging` và `prod`, reviewer và branch protection.
   Chỉ đặt DB/storage/webhook secrets ở đúng Environment. Không đặt bản Production
   cùng tên ở cấp repository/organization: GitHub có thể kế thừa secret cấp đó khi
   Environment thiếu. Code không thể xác định nguồn cấp của một secret đã resolve.
2. Đặt Repository Variable `BACKUP_STAGING_ENABLED=true`,
   `BACKUP_PRODUCTION_ENABLED=false`. Không đặt các cờ ở Environment: job chọn
   môi trường chạy trước khi có Environment context.
3. Kiểm tra project nguồn Staging, endpoint/project backup, bucket private riêng,
   prefix Staging, DB account chỉ đọc và storage quyền giới hạn với Lead; không
   đọc/paste giá trị secret ra log. Manual chọn `staging` trên default branch.
4. Job `select` validate event/input/cờ/default branch, xuất đúng environment và
   enabled. Job `backup` chỉ chạy khi enabled=true và dùng Environment đã chọn.
   Manual thiếu/sai input bị từ chối, không fallback Production. Thiếu DB/storage
   config fail trước dump; không có lookup biến Production thay thế trong CLI.
5. Schedule chỉ chọn `prod`; khi Production OFF, job backup SKIPPED, không kết nối
   DB, upload hay retention. Nhánh thử nghiệm bị chặn trước job có secrets;
   schedule chỉ có hiệu lực trên default branch. Cron không đổi, không bật Production.
6. Tắt cả hai: đặt cả hai Repository Variables thành `false`. Manual Staging và
   schedule Production đều có enabled=false và job backup SKIPPED.

Trước chạy thật: review output job select, tên Environment và approval; sau chạy,
đối chiếu log audit Actions/storage theo run ID và xác nhận không có job backup
Production trong các run đã xét. Không chạy thử Production để kiểm tra cờ OFF.
Giữ khóa concurrency theo môi trường để manual/cron không retention song song.
Local tests chứng minh nhánh logic, không chứng minh secrets/protection/audit thật.

### Timestamp, download và retention regression

Lỗi PR #182: `objectKey()` chỉ bỏ `.000Z`, nên `.123Z` tạo tên ngoài grammar của
`retention()`. Storage gọi validator này qua `owned()` và chặn upload với
`FAILED UPLOAD OBJECT_SCOPE`. Sửa bỏ toàn bộ phần `.mmm` trong tên sau `toISOString()`:
UTC đến giây, cắt phần lẻ, không làm tròn qua ngày. Date đầu vào vẫn giữ mili giây.
Runner dùng cùng key cho upload, verify, manifest và retention; manifest version 1
không thay đổi, không thêm/sửa metadata thời gian. Tên hợp lệ cũ vẫn hợp lệ.

Run ID và attempt tách các run trong cùng giây; nếu cùng run/attempt tạo cùng key,
adapter không upsert, chỉ chấp nhận bytes/hash trùng. Bytes khác báo OBJECT_COLLISION,
không ghi đè hay chạy retention. Retention vẫn sort giây → numeric run → attempt,
giữ N verified archive, bắt buộc chứa bản mới; foreign/unverified không bị xóa.

Để kiểm chứng: tải private archive và sidecar qua adapter/console được cấp quyền,
đối chiếu manifest key, archiveBytes và SHA-256 bằng
`Get-FileHash -LiteralPath <download.dump> -Algorithm SHA256` hoặc `sha256sum`.
So hash với manifest và hash nguồn trong SUCCESS summary; không dùng ETag.
Chạy `pg_restore --list` trên file tải về. Chỉ thao tác file synthetic/local QA
trong kiểm thử này, không đưa dump thật vào repo/log/Actions artifacts.
Gọi `verifiedKeys()` và `retention()` để đối chiếu tập keep/remove trước khi kiểm tra
storage còn đúng N archive cùng sidecar; xác nhận foreign/unverified và bản mới còn nguyên.

Khi lỗi: đọc stage/mã lỗi và run ID; không bật shell debug, không paste credentials.
Dump/verify lỗi: không retention, giữ bản cũ. List lỗi: không xóa gì. Delete lỗi:
kiểm tra từng object bằng console private được cấp quyền, không xóa hàng loạt.
Archive chưa có marker không được coi là backup an toàn; điều tra trước khi dọn.
Không tin rằng chỉ có `pg_restore --list` là đã chứng minh phục hồi đầy đủ.

## Kiểm thử và handoff PBI-036

`pnpm --filter @flowboard/api exec vitest run tests/backup.core.test.ts tests/backup.runner.test.ts tests/backup.storage.test.ts tests/backup.pg.test.ts tests/backup.report.test.ts`

`pnpm --filter @flowboard/api test:pbi004:local [đường-dẫn-bin-PostgreSQL]`

Launcher mặc định PostgreSQL 18, tạo cluster loopback ở thư mục temp, xác nhận
data directory/cluster name/port/user, tạo DB và marker ngẫu nhiên. Chỉ truyền
environment whitelist, không đọc `.env`, không dùng DB chung, không chạy migration.
Cuối run dừng cluster và kiểm tra scope trước xóa. Test DB trong suite thường skip
khi không được launcher opt-in; lần chạy chuyên dụng phải không có skip.

Đã chạy PostgreSQL 18.6 cô lập: 3 integration tests pass. Test tạo 5 archive thật,
upload/download qua Supabase REST mock trong bộ nhớ, HEAD/hash/list/retention N=3,
foreign objects còn nguyên; kiểm tra archive tải về bằng pg_restore thật, archive
hỏng bị từ chối và DB loopback không kết nối được báo lỗi. Không có bucket QA thật.
Các vòng RED đã ghi nhận core/runner/storage chưa tồn tại, lỗi libpq khi tích hợp,
và hai lỗi storage (legacy not-found, ambiguous upload retry); sửa implementation
đã đưa các trường hợp này về GREEN.

Kết quả QA lịch sử trước đợt sửa review #182 (không phải số liệu kiểm chứng mới):

| Kiểm tra | Kết quả |
| --- | --- |
| Core + runner + storage + PG unit + report | 50 pass |
| PostgreSQL cô lập riêng | 3 pass, 0 skip; cluster đã dọn |
| Regression API sau sửa mock | 967 pass, 111 skip; 70 test files pass, 11 skipped |
| Build API | Pass |
| Lint API | Exit 0; warning có sẵn và 2 warning finally trong test backup mới |
| Typecheck cuối | Pass |
| Test PG unit bổ sung | 2 pass; mock giữ promisify custom contract của Node |
| Test report bổ sung | 1 pass; mock khai báo đầy đủ kiểu tham số fetch |
| git diff --check | Pass |
| Workflow YAML | Đã đọc kiểm tra tĩnh; chưa chạy actionlint/parser hoặc runner thật |

Người dùng đã duyệt sửa contract mock. Chỉ sửa mock execFile trả `{stdout, stderr}`
qua promisify custom và khai báo tham số fetch; mọi assertion nghiệp vụ giữ nguyên.
Không chỉnh test hiện có của task khác hoặc đổi implementation để chiều mock.

PBI-036 nhận: chọn archive có marker verified; tải **private** cả archive/manifest
vào môi trường phục hồi cô lập, đối chiếu size/SHA-256 và chạy `pg_restore --list`.
Chỉ định DB tạm hoàn toàn mới, xác nhận danh tính cluster/DB trước restore. Lead
phê duyệt restore options/roles/extensions rồi chạy pg_restore vào DB tạm; đối chiếu
row counts và chức năng ứng dụng, ghi thời gian phục hồi/RPO/RTO. Xóa tài nguyên QA
theo scope đã kiểm tra. PBI-004 chưa chạy restore đầy đủ; không restore Production.

Logical dump không chứa Storage object bytes hay global roles và không thay PITR.
Supabase Auth/Storage schema/managed extensions cần kế hoạch phục hồi riêng.

## Kiểm chứng sửa review PR #182 — 26/11/2026

Thực hiện tại `C:\FlowBoard-PBI004-review`, nhánh `feature/PBI-004-backup-be`.
Không commit/push, không chạy workflow thật, không backup Production hoặc ghi đè
Staging. Không thao tác worktree `C:\FlowBoard-Project` hay source PBI-036/PBI-047/FE.

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| RED timestamp | 4 fail / 2 pass; full runner/storage flow lỗi FAILED UPLOAD OBJECT_SCOPE |
| RED workflow/notification | 16 fail trước khi có script/cờ mới |
| GREEN PBI-004 | 73 pass / 0 fail / 0 skip, 7 files |
| PostgreSQL 18.6 cô lập | 4 pass / 0 fail / 0 skip; cluster và thư mục tạm đã dọn |
| API regression | 990 pass / 0 fail / 112 skip; 72 files pass, 11 skipped |
| Receiver local | 3 tình huống install/build/PG, mỗi tình huống nhận đúng 1 POST |
| Notification errors | Thiếu channel, HTTP 500, network exception, timeout, exit != 0 đã kiểm tra |
| Environment selection local | Staging ON/Production OFF và cả hai OFF pass; input/cờ/ref sai bị chặn |
| Typecheck / build API | PASS |
| Lint API | Exit 0, warning; không sửa module ngoài phạm vi để dọn warning |
| Node script syntax/lint | PASS (`node --check`, `pnpm exec oxlint .github/scripts/backup-workflow.mjs`) |
| Git diff check | PASS |
| Actions hosted / Staging / recipient thật | BLOCKED — chưa xác minh quyền và kênh/config thực tế |

Lệnh suite PBI-004 mới: thêm `tests/backup.timestamp.test.ts` và
`tests/backup.workflow.test.mts` vào lệnh Vitest ở trên. Test workflow kiểm tra
logic chọn môi trường thực thi thật trong script và wiring YAML bằng assertions;
chưa chạy actionlint/YAML parser độc lập hoặc GitHub hosted Actions. Test fail setup
truyền outcome lỗi giả lập vào script; không phải lần chạy job GitHub thật.
Receiver HTTP local xác nhận nhận request, không phải người trực thật.

Test PostgreSQL `.123Z` chạy pg_dump/pg_restore thật nhưng storage là REST mock
trong process. Timestamp suite còn kiểm tra nhiều run cùng giây, cùng key/same
bytes idempotent và khác bytes bị OBJECT_COLLISION, manifest/hash/retention giữ đúng.
112 test skip thuộc suite cần opt-in/tài nguyên riêng, gồm 4 backup PostgreSQL;
4 test backup đó đã được chạy riêng bằng launcher, không coi skip là pass.

Lead còn cần cấp/quyết định: receiver/người trực tương thích payload, quyền thử
setup failure Staging; Environment protection và phân tách secret không kế thừa
Production; project DB Staging/read-only role, endpoint/bucket private backup,
storage quyền giới hạn và quyền manual run. Chỉ cấp qua quản lý secrets, không
paste vào chat/tài liệu. Chưa xác minh provider thật, nhận cảnh báo thật, lịch
hosted hoặc phục hồi đầy đủ. Kết luận trên thuộc vòng review ba yêu cầu trước;
điều kiện nghiệm thu mới được tách thành hai giai đoạn dưới đây.

## Nghiệm thu theo review bổ sung yêu cầu Storage authentication

Kết quả vòng bổ sung 26/11/2026 (tách khỏi số liệu lịch sử phía trên):

| Kiểm tra | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| RED storage authentication trước sửa | 7 | 11 | 0 |
| GREEN PBI-004, 8 test files | 91 | 0 | 0 |
| Storage authentication mới, nằm trong 91 test | 18 | 0 | 0 |
| Storage adapter cũ, nằm trong 91 test | 11 | 0 | 0 |
| Timestamp full-flow suite, nằm trong 91 test | 6 | 0 | 0 |
| Workflow/notification suite, nằm trong 91 test | 17 | 0 | 0 |
| PostgreSQL 18.6 cô lập riêng | 4 | 0 | 0 |
| Backend regression, 73 files pass / 11 files skipped | 1008 | 0 | 112 |

18 test mới dùng khóa giả cho cả `sb_secret_` và legacy, kiểm tra mọi header
request trong full runner/storage/manifest/download/list/retention flow, HEAD 404,
info probe với not-found 400/404, 401/403 ở request chính và probe, download 404,
public bucket và object ngoài scope. RED còn phát hiện probe 401/403 bị báo nhầm
thành HTTP 400; implementation nay giữ đúng mã lỗi. Không đổi assertion nghiệp vụ
test cũ. PostgreSQL dùng cluster tạm loopback đã xác minh danh tính; đã dừng và dọn.
Storage vẫn là mock, chưa dùng khóa/project/bucket thật.
112 test skip cần opt-in/tài nguyên riêng; gồm 4 backup PostgreSQL đã được chạy
PASS riêng bằng launcher. Không coi các test skip là pass và không cộng các dòng
con của suite 91 test vào tổng lần nữa.

Typecheck, build API, lint API (exit 0, 7 warning đã có từ vòng trước), syntax/lint
script Actions đều PASS. Ba bản sửa trước giữ nguyên source/tests trong lượt bổ sung.
`git diff --check` PASS; chưa commit/push/sửa PR, chưa có CI cho thay đổi local.

### Giai đoạn A — READY FOR RE-REVIEW

Hoàn thiện cả bốn yêu cầu: timestamp milliseconds, cảnh báo setup, cờ môi trường
độc lập và authentication khóa `sb_secret_`; regression/typecheck và quality gates
phải có kết quả thực tế. Giữ Production mặc định OFF và không chạy Production.
Sau khi người dùng phê duyệt mới commit/push trên nhánh PBI-004; không tự chỉnh PR.
PR phải dùng `Refs #38`, không dùng `Closes #38`; người được phép kiểm tra/cập nhật
tham chiếu này và ghi rõ checklist trên `main` đang chờ sau merge.
CI phải có kết quả kiểm chứng cho commit đã push trước khi xác nhận READY FOR
RE-REVIEW đầy đủ. Local PASS chưa thay thế commit/push/CI. Chưa có phê duyệt và
chưa chạy CI cho các thay đổi local: phần bàn giao này vẫn chờ, không tự đánh PASS.

Các kiểm chứng Staging/người trực thật thuộc Giai đoạn B, không phải điều kiện
phải chạy trước merge để đánh giá code ở Giai đoạn A.

### Giai đoạn B — POST-MERGE STAGING ACCEPTANCE

Chỉ bắt đầu sau khi PR đã merge và Lead xác nhận Environment Staging đã cấu hình,
được phép bật và có quyền thử. Checklist chờ nghiệm thu sau merge:

1. Lead xác nhận project nguồn Staging, DB account read-only, endpoint/bucket
   private riêng, prefix, storage credential, receiver/người trực và Environment
   protection. Giữ `BACKUP_PRODUCTION_ENABLED=false`; chỉ bật
   `BACKUP_STAGING_ENABLED=true` sau phê duyệt. Cả hai mặc định OFF nếu thiếu cờ.
2. Trên Actions chọn workflow ở `main` (default branch), manual environment
   `staging`. Theo dõi job select, Environment approval và backup job; ghi run URL,
   commit SHA, run ID/attempt, thời gian và kết quả, không ghi giá trị secrets.
3. Xác nhận archive và sidecar verified xuất hiện trong bucket private đã duyệt.
   Tải private archive/manifest, đối chiếu key, size và SHA-256 tải về với manifest
   và SUCCESS summary nguồn; kiểm tra archive bằng `pg_restore --list`.
4. Khi có đủ backup verified, đối chiếu tập keep/remove với retention N và kiểm tra
   storage còn đúng các bản hợp lệ, bản mới còn nguyên, foreign/unverified không bị
   xóa. Chỉ thử trong scope Staging được duyệt, không đổi prefix khi run đang chạy.
5. Thử lỗi setup có kiểm soát theo quy trình cảnh báo ở trên; xác nhận job FAILED,
   receiver ghi nhận và người trực xác nhận đúng run URL/thời gian. Khôi phục cấu
   hình bình thường sau test. HTTP mock hoặc 2xx đơn lẻ không chứng minh người nhận.
6. Kiểm tra lại Production OFF và audit Actions/storage trong khoảng thử nghiệm:
   không có Production backup job/upload/delete ngoài ý muốn. Không chạy Production
   để thử cờ OFF. Có thể đặt Staging OFF sau nghiệm thu nếu Lead yêu cầu.

Trạng thái hiện tại: **PENDING POST-MERGE**, chưa thực hiện workflow/backup thật,
chưa xác nhận bucket/receiver/người trực thật. Không coi các mục này là FAIL local.
Rà soát source còn thấy header kép tương tự ở attachments; không sửa vì ngoài
PBI-004. Không thay đổi source hoặc chức năng PBI-036.

## D01–D07 và checkpoint còn lại

| Quyết định | Hiện thực / cần Lead duyệt |
| --- | --- |
| D01 | N mặc định 3 cấu hình được; Lead chốt retention vận hành |
| D02 | Supabase REST theo repo; cấp bucket/project riêng, quyền và quota thực tế |
| D03 | Chưa xác minh kết nối DB thật hoặc IPv4/IPv6; cấp URI/SSL và thử có giám sát |
| D04 | prod mục tiêu schedule, staging tùy chọn manual; duyệt protection/manual PROD |
| D05 | Chưa có client encryption; nếu bắt buộc thì chưa được bật Production |
| D06 | Webhook cảnh báo setup + CLI; Lead cấp receiver tương thích và chỉ định người trực |
| D07 | Đề xuất 02:17 Việt Nam; Lead xác nhận giờ phù hợp |

Checkpoint A/B được kiểm chứng local fake PostgreSQL/storage mock. Checkpoint C
cần review workflow và permissions bởi Lead. D cần endpoint/bucket/secrets được
duyệt và manual thật có giám sát. E cần merge default branch và ghi nhận scheduled
run thực tế. Chưa xác minh Supabase thật, GitHub hosted runner, cron hay full restore.

Nguồn đối chiếu: [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html),
[Supabase Storage HEAD/info routes](https://github.com/supabase/storage/blob/master/src/http/routes/object/getObjectInfo.ts),
[GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
