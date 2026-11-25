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
Không chạy workflow backup trên push/PR. Repo variable `BACKUP_ENABLED=true` là
cổng bật sau review; mặc định không bật. Environment không nên tự tạo từ lần chạy
đầu tiên mà chưa có protection. Manual mặc định staging; lịch mặc định prod.

| Tên | Nguồn | Contract |
| --- | --- | --- |
| BACKUP_ENABLED | Repository Variable | Chỉ `true` sau Lead duyệt D01–D07 |
| BACKUP_DB_URL | Environment Secret | PostgreSQL URI, tài khoản đọc đủ quyền dump |
| BACKUP_STORAGE_ENDPOINT | Environment Variable | HTTPS origin Supabase đã được xác nhận |
| BACKUP_STORAGE_TOKEN | Environment Secret | Token do Lead cấp, không tự tái sử dụng secret attachments |
| BACKUP_STORAGE_BUCKET | Environment Variable | Bucket private chuyên dụng, chỉ ký tự chữ/số/`_`/`-` |
| ATTACHMENT_BUCKET | Environment Variable | Bắt buộc biết tên để chặn trùng bucket |
| BACKUP_STORAGE_PREFIX | Environment Variable | Ví dụ minh họa `database-backups`; không rỗng, không `/`, `..` |
| BACKUP_RETENTION_COUNT | Environment Variable | Số nguyên dương an toàn, mặc định 3 |
| BACKUP_ALERT_WEBHOOK | Environment Secret, tùy chọn | HTTPS webhook nhận JSON `{text: status}` |
| BACKUP_PG_BIN | Workflow cố định | `/usr/lib/postgresql/18/bin` |
| GITHUB_RUN_ID / GITHUB_RUN_ATTEMPT | GitHub tự cấp | Chỉ chữ số; CLI local QA tự sinh giá trị giả |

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
Webhook cấu hình thì CLI gửi cảnh báo lỗi backup; webhook lỗi không che lỗi gốc.
Lỗi setup/install/build trước CLI được step cuối ghi summary; phải bật GitHub
Actions failure notifications và chỉ định người trực. Workflow bị hủy cưỡng bức
cần theo dõi trực tiếp trong Actions.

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

Kết quả QA sau khi người dùng duyệt sửa contract mock:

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

## D01–D07 và checkpoint còn lại

| Quyết định | Hiện thực / cần Lead duyệt |
| --- | --- |
| D01 | N mặc định 3 cấu hình được; Lead chốt retention vận hành |
| D02 | Supabase REST theo repo; cấp bucket/project riêng, quyền và quota thực tế |
| D03 | Chưa xác minh kết nối DB thật hoặc IPv4/IPv6; cấp URI/SSL và thử có giám sát |
| D04 | prod mục tiêu schedule, staging tùy chọn manual; duyệt protection/manual PROD |
| D05 | Chưa có client encryption; nếu bắt buộc thì chưa được bật Production |
| D06 | GitHub failure notifications + optional generic JSON webhook; chỉ định người trực |
| D07 | Đề xuất 02:17 Việt Nam; Lead xác nhận giờ phù hợp |

Checkpoint A/B được kiểm chứng local fake PostgreSQL/storage mock. Checkpoint C
cần review workflow và permissions bởi Lead. D cần endpoint/bucket/secrets được
duyệt và manual thật có giám sát. E cần merge default branch và ghi nhận scheduled
run thực tế. Chưa xác minh Supabase thật, GitHub hosted runner, cron hay full restore.

Nguồn đối chiếu: [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html),
[Supabase Storage HEAD/info routes](https://github.com/supabase/storage/blob/master/src/http/routes/object/getObjectInfo.ts),
[GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
