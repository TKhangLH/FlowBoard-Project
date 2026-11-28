# PBI-036 — Diễn tập khôi phục PostgreSQL

## Giai đoạn 2 — Storage read-only preflight riêng

**BLOCKED đối với Storage thật.** Code và kiểm thử mock được thực hiện trong giai
đoạn này; không dùng kết quả mock để chứng minh project, bucket hoặc quyền token
trên dịch vụ thật. Chưa có bằng chứng Lead xác nhận credential/scope và kênh cấp
token. Không gọi Supabase để thử credential khi gate chưa đủ.

Kiểm thử giai đoạn 2: 59 test mới PASS; tổng restore unit/mock 130 PASS và backup
compatibility 93 PASS trong regression cuối. Backend regression 1.155 PASS,
144 SKIP (integration cần opt-in không được tính PASS). Typecheck, build, scripts
compile và lint exit 0; lint chỉ còn 7 warning có sẵn. Diff whitespace check PASS.
TDD đã ghi nhận RED khi thiếu module và RED khi manifest đổi sau discovery vẫn
tải archive; implementation GREEN mà không sửa assertion cũ. Các HTTP và tiến
trình pg_restore trong test giai đoạn 2 đều là mock; không gọi Storage thật, không
tải backup thật, không Restore, không migration hoặc khởi động database.

Entrypoint riêng là `scripts/preflight-pbi036-storage.ts`, không import `pg`,
ứng dụng/API smoke, adapter DB, migrator hoặc restore runner. Không nạp `.env`.
Parent tạo child environment mới bằng `preflightEnvironment`; chỉ truyền runtime
PATH/SystemRoot/WINDIR/TEMP/TMP, các biến Storage bên dưới, guard encryption và
các biến evidence/công cụ preflight. Không đọc hoặc chuyển tiếp DATABASE_URL,
AUTH_TEST_DATABASE_URL, BACKUP_DB_URL, cờ shared DB, token attachments, thông tin
đăng nhập smoke, NODE_OPTIONS, NODE_PATH hoặc libpq defaults. Operator phải khởi
chạy từ shell tin cậy, không dùng --env-file/dotenv hay preload qua NODE_OPTIONS.

| Biến | Contract cấu hình preflight |
| --- | --- |
| BACKUP_STORAGE_ENDPOINT | HTTPS origin đúng project ref `uqmlelsmgadoxhnxgcck`; không userinfo, query, hash hoặc path phụ |
| BACKUP_STORAGE_BUCKET | `flowboard-db-backups` |
| BACKUP_STORAGE_PREFIX | `database-backups`, chưa nối environment |
| BACKUP_ENVIRONMENT | `staging`; prefix thực tế `database-backups/staging/` |
| PBI036_STORAGE_PUBLISHABLE_KEY | Publishable key `sb_publishable_…` của FlowBoard-Staging, dùng cho header `apikey` |
| PBI036_STORAGE_ACCESS_TOKEN | Access token Supabase Auth còn hạn của user đã được duyệt quyền metadata/list/read, dùng cho `Authorization: Bearer` |
| ATTACHMENT_BUCKET | Chỉ dùng kiểm tra khác bucket backup |
| BACKUP_ENCRYPTION_KEY_REF | Phải unset/empty; encrypted archive chưa hỗ trợ |
| PBI036_PREFLIGHT_PG_BIN | Thư mục công cụ pg_restore 18 tin cậy, dùng để đọc TOC local |
| PBI036_STORAGE_PROJECT_APPROVAL_REF | Tham chiếu evidence Lead đã đối chiếu project name FlowBoard-Staging và project ref/endpoint |
| PBI036_STORAGE_CREDENTIAL_APPROVAL_REF | Tham chiếu review credential identity + ACL/RLS/grants, chỉ metadata/list/read cho bucket/prefix này |
| PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF | Evidence operator đã xác nhận bucket private trước kết nối; API metadata còn kiểm tra lại khi đọc thật |
| PBI036_STORAGE_SECURE_DELIVERY_REF | Evidence token được cấp qua kênh bảo mật, không chứa token trong ref |
| PBI036_STORAGE_NETWORK_APPROVAL_REF | Phê duyệt riêng cho lần đọc thật; không cần cho kiểm tra readiness offline |

Các ref là **attestation của operator tới evidence đã được review**, không phải
xác minh ACL tự động hoặc proof bằng mật mã. Không điền placeholder/giá trị tùy ý
để vượt gate. Operator/Lead phải review nội dung evidence bên ngoài chương trình;
thiếu evidence, credential có scope chưa rõ hoặc có quyền ghi/xóa chưa được review
thì giữ UNVERIFIED/BLOCKED. Không suy luận quyền từ token shape/JWT role hoặc từ
GET/list thành công. Không thử upload/update/delete để xác minh quyền. Không ghi
token, ref nhạy cảm hoặc secret vào command line, repo, log hay báo cáo.

PBI-036 kiểm tra định dạng publishable key và cấu trúc JWT user
(`role: authenticated` và UID hợp lệ) trước khi truy cập Storage. Supabase xác
thực chữ ký, thời hạn và policy RLS khi đọc thật. `BACKUP_STORAGE_TOKEN` tiếp tục
là cấu hình riêng của luồng PBI-004. Tài khoản đọc Storage và tài khoản FlowBoard
để kiểm tra API sau restore được cấp riêng.

### Quy trình và giới hạn HTTP

1. Cấp riêng các biến được duyệt qua process environment/secret manager. Không
   source root `.env`. Mặc định entrypoint kiểm tra config/evidence offline:

   ```powershell
   pnpm --filter @flowboard/api preflight:pbi036:storage --check-config
   ```

   `READY_FOR_REAL_STORAGE_PREFLIGHT` chỉ nghĩa cấu hình và attestation đã đủ về
   mặt cấu trúc; chưa có HTTP, chưa chứng minh bucket thực tế, credential scope,
   quyền object read hay archive hợp lệ. Thiếu config/gate thì BLOCKED.
2. Báo readiness và chờ người dùng phê duyệt đọc thật. Chỉ sau đó mới cấp network
   approval ref và dùng mode `--read-storage`; không tự chuyển mode. Giai đoạn
   triển khai hiện tại không chạy mode này và không tải backup thật.
3. Trong read mode, `guardedStorageFetch` chặn mọi method/URL/body ngoài allowlist,
   trước gọi network. Chỉ GET metadata `/storage/v1/bucket/flowboard-db-backups`,
   POST đúng `/storage/v1/object/list/flowboard-db-backups` với prefix chính xác,
   limit 100/offset hợp lệ/sortBy name asc, GET marker/archive và HEAD archive có
   key hợp lệ PBI-004 trong đúng prefix. POST khác, PUT/PATCH/DELETE, URL có query,
   signed URL, object ngoài prefix, route khác và header ghi/override đều bị chặn.
   Redirect bị từ chối. Không có method upload/update/upsert/remove/retention cleanup
   trong API preflight. Adapter PBI-004 được giữ nguyên, chỉ các method đọc được gọi.
4. GET bucket phải trả public=false trước list. Adapter list hết các trang rồi
   nhận các archive có marker v1 verified, sort theo quy tắc PBI-004 (timestamp,
   run ID, attempt dạng số). Không tự đổi sang backup cũ khi marker, HEAD, download,
   checksum hoặc inspection lỗi. Archive mới chưa có verified marker không được chọn.
5. Đọc lại manifest của backup verified mới nhất, validate trước download để chặn
   marker thay đổi sau discovery. Kiểm tra key/version/status/format/encryption,
   archiveBytes và SHA-256. HEAD size phải khớp manifest; bytes tải về phải khớp
   size và SHA-256 qua `checkArchive`. Không dùng ETag thay SHA-256. Scope tin cậy
   vẫn phụ thuộc ACL bucket; checksum trong cùng bucket không phải chữ ký độc lập.
6. Chỉ chấp nhận custom archive PGDMP, dùng pg_restore 18 --version/--list trên
   file tạm private để kiểm tra TOC, major nguồn/dumper không vượt 18 và extension
   trong danh sách hỗ trợ. Không --dbname, --clean, --create, SQL extraction/execution hoặc DB
   connection. --list không chứng minh schema/data có thể restore thành công;
   verification dữ liệu và auth thuộc giai đoạn Restore riêng.

Giới hạn đọc: archive tối đa 256 MiB, manifest 256 KiB, page list 1 MiB, metadata
bucket 64 KiB; vượt giới hạn thì chặn, không tự tăng. Stream cũng bị giới hạn khi
không có Content-Length. Archive chỉ tồn tại trong memory và OS temp riêng
flowboard-storage-preflight-*, file mode 0600/directory 0700 khi OS hỗ trợ. Inspector
dùng environment runtime tối thiểu, timeout/maxBuffer hữu hạn. Cả inspection thành
công/lỗi đều dọn file tạm sau kiểm tra canonical path. Cleanup lỗi là FAIL, cần
operator xử lý theo data handling đã được duyệt; unlink không phải secure erase,
Windows cần ACL/ổ đĩa phù hợp. Không ghi archive/SQL/user data vào report hoặc repo.

### Mã lỗi và dừng an toàn

Report gồm status/code từ allowlist. Với `EXTENSION_UNSUPPORTED`, report có thể
thêm `unsupportedExtensions` và `hasUnrecognizedExtensions` (còn mục ngoài
danh mục). Tên ngoài danh sách hỗ trợ không được ghi vào báo cáo.
Report không có token, URI, signed URL, response
body, object content hoặc raw pg_restore stderr. Process con cũng không được phép
chuyển tiếp output ngoài envelope này. Chỉ PASS/ARCHIVE_VERIFIED chứng minh lượt
đọc/kiểm tra archive đã hoàn tất; không đồng nghĩa SAFE TO RESTORE.

| Mã | Ý nghĩa/hành động |
| --- | --- |
| CONFIGURATION / SOURCE_SCOPE | Thiếu/sai biến hoặc endpoint/bucket/prefix/env ngoài Staging; không HTTP |
| APPROVAL_REQUIRED | Thiếu attestation/phê duyệt mạng; không HTTP, chờ Lead |
| STORAGE_READ_ONLY | Request ngoài allowlist bị chặn trước network |
| PRIVATE_BUCKET_REQUIRED | Bucket không private; dừng trước list/download |
| HTTP_401 / HTTP_403 | Thiếu quyền/xác thực; không retry, không thử ghi và không tự thay token |
| HTTP_404 / STORAGE_NETWORK | Thiếu object hoặc lỗi network; dừng, không fallback |
| NO_BACKUP | Không có backup verified hợp lệ; không tạo backup mới để lấp evidence |
| MARKER_INVALID / LIST_INVALID / LIST_LIMIT | Marker/list sai, trùng hoặc vượt giới hạn; dừng |
| OBJECT_SIZE / ARCHIVE_SIZE / STORAGE_SIZE_LIMIT | Size HEAD/bytes/giới hạn không đạt; dừng |
| ARCHIVE_CHECKSUM | SHA-256 không khớp; không bypass hoặc chọn bản cũ |
| ARCHIVE_FORMAT / ARCHIVE_INSPECTION_FAILED | Container/TOC không hợp lệ; không Restore |
| PG_VERSION_MISMATCH / EXTENSION_UNSUPPORTED | Tool/source/extension chưa hỗ trợ; review riêng |
| CLEANUP_FAILED | Không chứng minh được cleanup; giữ FAIL và chờ operator |
| INTERNAL / PROCESS_FAILED | Lỗi chưa phân loại; chỉ report mã an toàn, không in lỗi thô |

Không tự thay config/token, tạo backup, sửa policy, chạy retention hoặc Restore khi
lỗi. Chuyển sang Restore cần phê duyệt riêng sau real preflight PASS, evidence
counts cùng snapshot theo AC03, tài khoản/business smoke được duyệt và một cluster
PostgreSQL 18 disposable mới với guard/identity/empty database PASS. Module Storage
preflight không thực hiện hoặc tự động kích hoạt bất kỳ bước chuyển tiếp nào.

## Safety preparation — cấu hình riêng, không Restore thật

Không nạp root `.env` vào launcher/CLI. Không chạy `pnpm dev`, `pnpm start`,
`dotenv/config`, `--env-file` hoặc source toàn bộ file cấu hình để chuẩn bị Restore.
Root `.env` chứa URL/cờ cho database dùng chung không phải cấu hình PBI-036.
CLI backup và restore chỉ đọc process environment; `index.ts` của ứng dụng mới
có đường nạp dotenv. Không gọi entrypoint ứng dụng trong bước chuẩn bị.

Module `src/restore/config.ts` tạo child environment mới bằng allowlist:

| Nhóm | Biến được truyền |
| --- | --- |
| Runtime tối thiểu | PATH, SystemRoot, WINDIR, TEMP, TMP |
| Chỉ khi operator chọn storage drill | BACKUP_STORAGE_ENDPOINT, BACKUP_STORAGE_BUCKET, ATTACHMENT_BUCKET, BACKUP_STORAGE_PREFIX, BACKUP_ENVIRONMENT, PBI036_STORAGE_PUBLISHABLE_KEY, PBI036_STORAGE_ACCESS_TOKEN |
| Smoke có tài khoản được duyệt | RESTORE_TEST_EMAIL, RESTORE_TEST_PASSWORD |
| Guard encryption | BACKUP_ENCRYPTION_KEY_REF; nếu có giá trị thì chặn, chưa hỗ trợ |

Không kế thừa DATABASE_URL, AUTH_TEST_DATABASE_URL, BACKUP_DB_URL, bất kỳ cờ
ALLOW_SHARED_DB nào, libpq defaults, NODE_OPTIONS hoặc cấu hình proxy. Fixture
mode và safety mode không truyền token Storage hay thông tin tài khoản thật.
RESTORE_DB_URL, RESTORE_DISPOSABLE_ID, RESTORE_DATA_DIRECTORY và BACKUP_PG_BIN
được launcher tự tạo cho CLI; không lấy từ cấu hình DB dùng chung. Không tự tạo
alias từ token card-attachments hoặc sao chép Production credentials.

Operator cấp riêng các biến Storage được duyệt qua process environment/secret
manager, không lưu giá trị vào repo hay lệnh được ghi log. Với nguồn hiện tại,
Lead cần xác nhận endpoint/project ref thuộc FlowBoard-Staging, bucket private
flowboard-db-backups, prefix gốc database-backups và environment staging. Code
tự ghép database-backups/staging/; không đưa environment vào prefix gốc hai lần.
ATTACHMENT_BUCKET chỉ phục vụ guard bucket tách biệt. Không cần BACKUP_DB_URL,
GITHUB_RUN_ID hoặc GITHUB_RUN_ATTEMPT để đọc backup.

Quyền đọc thực tế và scope credential vẫn UNVERIFIED cho đến khi có evidence
ACL/RLS được Lead duyệt. GET/list thành công không chứng minh không có quyền
ghi/xóa; không thử upload/delete để kiểm tra quyền. Adapter PBI-004 không đổi;
CLI PBI-036 chỉ cung cấp bốn phương thức initialize/verifiedKeys/readManifest/
download cho runner. Đây là giới hạn đường gọi, không phải chứng minh quyền token.

### Kiểm tra local không migration, không Storage

```powershell
pnpm --filter @flowboard/api test:pbi036:local 'C:/Program Files/PostgreSQL/18/bin' --safety-only
```

Safety mode chạy `restore.safety.postgres.test.ts`: tám test trên database trống,
marker sai, đối tượng table/schema/function/type và data directory sai. Chỉ tạo
DDL fixture tổng hợp trong cluster mới và dọn chính các đối tượng đó; không gọi
migrator, không đọc file migration, không tải archive hay chạy pg_restore. Suite
fixture đầy đủ ở mục 1 dùng migrator, nên không chạy khi phạm vi cấm migration.
Không kết hợp --safety-only với --storage-drill.

Trước tạo database, launcher kiểm tra tất cả công cụ PostgreSQL major 18, data
directory canonical dưới OS temp riêng, PG_VERSION, postmaster.pid (PID, directory,
port, loopback, trạng thái ready), process còn sống và executable đúng bộ PostgreSQL
được chọn. Windows dùng Get-Process chỉ với PID mới và dùng `netstat -ano` để
đối chiếu PID và địa chỉ listener trên cả IPv4 và IPv6. Linux đối chiếu /proc/PID/exe và socket inode
trong /proc/PID/fd với /proc/net/tcp, tcp6. Cổng phải thuộc chính PID PostgreSQL,
chỉ có listener 127.0.0.1; không chấp nhận proxy hoặc listener wildcard.
OS khác hoặc không đọc được danh tính đều chặn. Sau đó đối chiếu server version 18,
listen_addresses đúng 127.0.0.1, host/port, cluster name, role và thời điểm khởi động
với PID file. Port 55432 bị chặn cả khi chọn port và khi nhận RESTORE_DB_URL.

Guard Restore kiểm tra lại process/server, marker database và không có đối tượng
người dùng trước pg_restore. Không chấp nhận cluster chỉ vì có tên hoặc port giống
fixture. Cleanup chỉ stop cluster khi process và thư mục tạm được xác minh; nếu
không chứng minh được thì giữ thư mục và báo lỗi, không stop PostgreSQL hiện có.
Cluster với trust authentication chỉ phù hợp máy local được kiểm soát; không hỗ
trợ tiến trình local không đáng tin cậy hoặc tài nguyên dùng chung.

Launcher không chuyển tiếp raw stdout/stderr/log server của tiến trình con.
Khi thành công, launcher báo mode đã PASS và xác nhận cleanup. Khi lỗi, launcher
trả JSON với giai đoạn `stage`, mã lỗi `code` và trạng thái `cleanup`.
`PROCESS_INSPECTION_TIMEOUT` là quá thời gian chờ công cụ kiểm tra Windows.
`PROCESS_INSPECTION_FAILED` là công cụ kiểm tra trả lỗi.
`UNSAFE_DESTINATION` là thiếu hoặc sai bằng chứng danh tính.
`DESTINATION_UNAVAILABLE` cũng được trả khi cổng yêu cầu khác cổng trong PID file
của cụm tạm. Launcher dừng trước khi kết nối cổng đó.
Nếu `cleanup` là `UNVERIFIED`, làm theo mục 8 để xác minh cụm tạm trước khi chạy lại.
Chi tiết report trực tiếp của CLI vẫn theo mục 6.
Không diễn giải success fixture/safety thành quyền đọc Storage thật hoặc AC03 PASS.

Lượt chuẩn bị ban đầu: unit restore 71/71 PASS; backend regression 1.096 PASS,
144 SKIP (bao gồm 8 safety integration và 7 fixture integration cần opt-in).
Typecheck/build/lint exit 0; lint có 7 warning có sẵn. Whitespace check PASS
cho file tracked và file mới theo quy ước CRLF của repository. Integration safety
trong sandbox exit 1; yêu cầu chạy
ngoài sandbox bị từ chối, nên runtime process/cluster verification mới chưa được
chứng minh và được ghi BLOCKED. Kiểm tra chỉ đọc không thấy thư mục tạm PBI-036
hoặc postmaster.pid còn sót sau lần chạy thất bại. Không coi integration SKIP hoặc kết quả 7/7 cũ
là evidence cho guard mới. Chưa chạy Storage thật hoặc Restore thật.

Lượt tiếp theo đã được duyệt đúng một lệnh --safety-only ngoài sandbox: exit 0,
8/8 safety integration PASS, cluster identity/listener ownership được guard xác
minh và launcher xác nhận cleanup. Guard chứng minh server major 18; output tổng
hợp không hiển thị minor nên không xác nhận riêng 18.6 từ output của lượt đó.
Không chạy thêm lệnh sau integration trong lượt được duyệt; không kết nối Storage
hoặc Supabase. Trạng thái BLOCKED ở đoạn trước là lịch sử của lần chạy sandbox,
không phải kết quả integration mới nhất. Giai đoạn 2 chỉ chạy mock, không chạy lại
cluster và không dùng kết quả local làm evidence quyền Storage thật.

**BLOCKED — chưa hoàn thành, chưa READY FOR HANDOFF.** [Bảng đối chiếu AC và
điều kiện gỡ chặn](pbi-036-gap-analysis.md) là căn cứ nghiệm thu hiện tại. JSON
`status: PASS` của runner hiện có chỉ phản ánh kiểm tra kỹ thuật; chưa đủ AC03
nếu thiếu counts nguồn độc lập cùng snapshot. Không dùng kết quả local hoặc
counts lấy từ chính archive để thay bằng chứng backup thật.

## Mục tiêu, phạm vi, điều kiện

Khôi phục archive mới nhất đã verified của PBI-004 vào cluster PostgreSQL local
disposable hoàn toàn mới. Không kết nối DB nguồn, Staging hoặc Production.
Logical dump không bao gồm bytes Storage hay global roles, không thay thế PITR.
Máy phải có Node 22+, pnpm 9 và PostgreSQL **18** đầy đủ `initdb`, `pg_ctl`,
`psql`, `pg_restore`, `pg_dump`. QA đã chạy 18.6 trên Windows. Cài dependency theo
lockfile. Không mở `.env`, bật shell tracing, in environment, URI hay credentials.

Archive là SQL thực thi: chỉ dùng backup từ nguồn được tin cậy. Cluster chỉ dành
cho diễn tập, không mount tài nguyên dùng chung và không cho client khác truy cập.
Hỗ trợ `plpgsql` và năm extension đã kiểm tra:
`pg_stat_statements`, `pgcrypto`, `supabase_vault`, `unaccent`, `uuid-ossp`.
Extension ngoài danh sách bị chặn. Restore còn kiểm tra extension cần thiết có
sẵn trên PostgreSQL đích và thư viện cần preload đã được nạp.
Supabase temporary project chưa được adapter này hỗ trợ.

## 1. Kiểm thử lại toàn quy trình bằng dữ liệu giả

Từ root repository trên Windows:

```powershell
pnpm --filter @flowboard/api build
pnpm --filter @flowboard/api test:pbi036:local 'C:/Program Files/PostgreSQL/18/bin'
```

Launcher không nạp dotenv, chỉ kế thừa environment hệ thống tối thiểu; tạo cluster
loopback cổng ngẫu nhiên, data directory dưới OS temp, cluster name/run ID ngẫu
nhiên và role `flowboard_disposable`. Xác nhận danh tính server trước tạo DB.
Integration tạo fixture từ migration thật và các nâng cấp auth/profile hiện có;
dump fixture chỉ nhằm kiểm thử, giữ archive/manifest v1 trong **storage mock**,
khôi phục sang database mới, chạy health/login/profile qua HTTP thật.
Không gọi storage thật; không được dùng kết quả này thay bằng chứng AC01.

Để chạy lại fixture gồm đủ năm extension, dùng PostgreSQL 18 Linux có
`supabase_vault` 0.3.1 và script cung cấp khóa Vault **giả** đã được chuẩn bị:

```sh
pnpm --filter @flowboard/api test:pbi036:local /usr/lib/postgresql/18/bin \
  --vault-key-script=/usr/local/bin/pbi036-synthetic-vault-key
```

Chế độ này chạy preflight với Storage mô phỏng trước restore, rồi kiểm tra
bốn bảng, API và khả năng đọc lại giá trị thử nghiệm từ Vault.
`--vault-key-script` nhận đường dẫn tuyệt đối đến chương trình tin cậy trên
Linux. Launcher chỉ truyền đường dẫn cho PostgreSQL. Khóa không đi qua argv,
report hoặc repo. Với dữ liệu thật, operator phải có phương án quản lý khóa
được duyệt và cấu hình đúng khóa của nguồn khi archive chứa bản ghi Vault.
Khóa thử nghiệm chỉ dùng với fixture.

Kỳ vọng suite integration không có skip và có thông báo cluster đã dừng/xóa. Mỗi lần chạy lại
tạo cluster độc lập. Bộ unit thường sẽ skip integration khi chưa có launcher;
skip không phải PASS. Một số môi trường Windows sandbox chặn restricted token
của pg_ctl; chỉ chạy lại launcher với quyền local được duyệt, không đổi DB đích.

## 2. Chuẩn bị nguồn PBI-004 cho diễn tập bucket thật

Operator cấp cấu hình qua secret manager/process environment được duyệt, không
đưa giá trị vào lệnh, file repo hoặc báo cáo. Tên dưới đây là contract PBI-004,
không suy đoán từ attachments hay database:

| Biến | Yêu cầu |
| --- | --- |
| BACKUP_STORAGE_ENDPOINT | HTTPS origin đã xác nhận của Supabase Storage |
| PBI036_STORAGE_PUBLISHABLE_KEY | Publishable key của project nguồn Staging dành cho `apikey` |
| PBI036_STORAGE_ACCESS_TOKEN | Access token Supabase Auth của user được duyệt quyền metadata/read/list; không cấp write/delete |
| BACKUP_STORAGE_BUCKET | Bucket private backup, khác attachments |
| ATTACHMENT_BUCKET | Tên bucket attachments dùng để chặn trùng |
| BACKUP_STORAGE_PREFIX | Prefix PBI-004, không có slash cuối |
| BACKUP_ENVIRONMENT | `staging` chỉ định **nguồn archive** cho diễn tập này |
| PBI036_APPROVED_BACKUP_KEY | Key đầy đủ của archive Staging đã được duyệt, kết thúc bằng `.dump` |
| PBI036_APPROVED_BACKUP_SHA256 | SHA-256 gồm 64 ký tự hex chữ thường, lấy từ bằng chứng của lượt backup đã duyệt |
| PBI036_APPROVED_NOLOGIN_ROLES | Tùy chọn. Danh sách role Supabase công khai đã duyệt cho đúng archive, phân cách bằng dấu phẩy |
| RESTORE_TEST_EMAIL / RESTORE_TEST_PASSWORD | Tài khoản kiểm thử được duyệt đã tồn tại trong backup |

Không cấp BACKUP_DB_URL/DATABASE_URL, không chạy lệnh backup để tạo bằng chứng.
Token service role rộng không đáp ứng mục tiêu least privilege; operator cần xác
minh ACL/RLS thực tế. HTTP POST chỉ được dùng cho endpoint **list**, không upload.
Nếu backup chứa dữ liệu thật thì phải có phê duyệt xử lý dữ liệu trước diễn tập;
phiên triển khai này chỉ dùng fixture giả, chưa truy cập dữ liệu thật.

## 3. Chạy restore từ bucket vào cluster mới

Chỉ chạy sau khi operator cấp cấu hình đúng scope, có evidence counts nguồn độc lập
và Lead duyệt đúng archive. Đặt `BACKUP_ENVIRONMENT=staging` và cấp cặp
`PBI036_APPROVED_BACKUP_KEY` / `PBI036_APPROVED_BACKUP_SHA256` trước khi chạy.
Launcher kiểm tra cặp này trước khi tạo cụm. CLI tải đúng manifest theo key,
so hash manifest với hash đã duyệt, rồi xác minh SHA-256 của bytes tải về trước
khi gọi PostgreSQL restore:

```powershell
pnpm --filter @flowboard/api build
pnpm --filter @flowboard/api test:pbi036:local 'C:/Program Files/PostgreSQL/18/bin' --storage-drill
```

Với archive có `supabase_vault`, dùng PostgreSQL 18 Linux có đủ extension,
chạy chế độ `--storage-drill` và thêm
`--vault-key-script=/duong/dan/den/script-cap-khoa-da-duyet`. Máy đích phải
giữ nguyên các kiểm tra cụm tạm và database trống của launcher. Kết quả preflight
Storage chỉ xác nhận cấu trúc archive. Việc đọc được bản ghi Vault được kiểm
tra sau restore và không xuất giá trị đã giải mã.

Mode này không tạo fixture/backup. Launcher tạo DB trống `flowboard_restore_<id>`,
comment `pbi036:<id>` rồi gọi CLI `pnpm --filter @flowboard/api restore` tương đương
với `RESTORE_DB_URL`, `RESTORE_DISPOSABLE_ID`, `RESTORE_DATA_DIRECTORY`,
`BACKUP_PG_BIN` do launcher cấp nội bộ. Không tự đặt URI trỏ tới DB có sẵn.
Timeout CLI tổng 15 phút, pg_restore tối đa 10 phút. Không chạy cron/workflow.

Launcher in đường dẫn `report` sau khi ghi JSON vào
`apps/api/.cache/pbi036-reports/drill-*/report.json`. Mỗi lượt có thư mục riêng.
Giữ file theo quy trình lưu bằng chứng đã duyệt vì `.cache` có thể bị dọn.
Trên Windows, chạy dưới tài khoản và thư mục có ACL phù hợp với dữ liệu diễn tập.

CLI xác minh actual host/port, role, database, cluster name, canonical data directory
và comment; DB không có user relation/routine/type/schema/extension ngoài whitelist.
Trước restore kiểm tra lại. Không dùng `--clean`, `--create` hoặc xóa schema.
Lệnh thực tế của executor (connection qua libpq env, không có URI trong argv):

```text
pg_restore --list <private-temp-archive>
pg_restore --data-only --schema=public --table=users --table=workspaces --table=boards --table=cards --file <private-temp-snapshot.sql> <private-temp-archive>
pg_restore -w --dbname <disposable-db-name> --single-transaction --exit-on-error --no-owner --no-acl <private-temp-archive>
```

## 4. Cách chọn và kiểm chứng

Khi cần rà soát role của một archive đã duyệt, operator gắn file dump chỉ đọc
vào container Linux riêng chạy bằng `--network none`. Chạy launcher với
`--schema-role-check=/input/backup.dump`, `--archive-sha256=<SHA-256 đã duyệt>`
và cấu hình Vault đã duyệt nếu archive chứa extension. Launcher đối chiếu hash
của bản sao cục bộ rồi thử `pg_restore --schema-only --no-owner --no-acl`
trong các transaction riêng trên PostgreSQL tạm. Mỗi role Supabase công khai
được báo thiếu chỉ được tạo với `NOLOGIN` trong cụm kiểm tra. Chế độ này không
đọc hay nạp bản ghi qua pg_restore và không gọi Storage hoặc API FlowBoard.

Chỉ dùng `missingRoles` làm danh sách cần duyệt khi có `status=PASS` và
`cleanup=VERIFIED`. `FAIL` có thể kèm danh sách một phần nếu gặp role tùy chỉnh
hoặc lỗi schema khác. Không cấp danh sách một phần cho lượt restore thật.

Backup Staging #13 (run `46049507316`, attempt `1`) đã qua kiểm tra SHA-256
và schema ngoại tuyến với `missingRoles=["authenticated"]` và `cleanup=VERIFIED`.
Nếu Lead duyệt lượt chạy lại cho đúng archive, đặt
`PBI036_APPROVED_NOLOGIN_ROLES=authenticated`. Áp dụng cấu hình này cho cụm
tạm của lượt #13. Lấy kết quả restore dữ liệu, API và đối chiếu số đếm nguồn
riêng để nghiệm thu AC03.

Preflight Storage liệt kê các archive đã xác minh để kiểm tra bản mới nhất.
`--storage-drill` đọc trực tiếp archive Staging đã được duyệt và manifest v1
đi kèm theo key. Thiếu archive, lỗi quyền, manifest sai hoặc sai kích thước/hash
đều FAIL. SHA-256 được tính từ bytes đã tải. Archive khác không được chọn thay thế.

Manifest PBI-004 v1 không chứa số đếm. Executor trích COPY text từ **chính archive**,
đếm đủ bốn block `public.users/workspaces/boards/cards` trước restore. Không đối
chiếu Production hiện tại. Thiếu/duplicate/incomplete block hoặc định dạng INSERT
không được hỗ trợ trả BLOCKED `COUNTS_UNAVAILABLE`, không giả định zero.

Để đạt AC03, đối chiếu thêm số đếm thực tế sau restore với số đếm nguồn độc lập
trong `SNAPSHOT_EVIDENCE` của lượt backup Staging. Dùng dòng có `archiveKey`
và `sha256` khớp với cặp đã duyệt. Với backup cũ thiếu bằng chứng snapshot,
không lấy số đếm hiện tại để thay thế.

Sau restore, kiểm tra tồn tại bảng bằng `to_regclass`, rồi thực hiện các truy vấn:

```sql
SELECT count(*) FROM public.users;
SELECT count(*) FROM public.workspaces;
SELECT count(*) FROM public.boards;
SELECT count(*) FROM public.cards;
```

Executor xuất từng expected/actual/PASS/FAIL và kiểm tra orphan trên quan hệ
workspaces.owner_id → users, boards.workspace_id → workspaces,
lists.board_id → boards, cards.list_id → lists. Lỗi table/column/schema là FAIL.

## 5. API và đăng nhập

CLI khởi động FlowBoard Fastify thật ở loopback cổng ngẫu nhiên, repo PostgreSQL
trỏ chính DB restore; JWT key tạm tự sinh, logger tắt, không nạp config Production.
Gọi GET `/health`, POST `/api/auth/login` (Origin localhost:5173), rồi GET
`/api/users/me` bằng access token mới và đối chiếu email tài khoản kiểm thử.
Repo hiện dùng password_hash Argon2 nội bộ, không cần Supabase Auth cho luồng này.
Không mock authentication, không log body/token/cookie. Thiếu account trả BLOCKED;
account không tồn tại/mật khẩu sai/tài khoản khóa hoặc API lỗi trả FAIL.

Sau profile, smoke chọn workspace có membership của tài khoản test trong DB
restore, gọi GET `/api/workspaces/:id` bằng access token và đối chiếu id/name.
Repository là PostgreSQL thật; không tạo workspace/membership sau restore để
đạt kiểm tra. Thiếu workspace truy cập được trả `business: BLOCKED`, status
BLOCKED. Tài khoản cho diễn tập thật cần có membership từ trước thời điểm backup.
Không chạy `pnpm dev` hoặc `pnpm start` cho diễn tập: `index.ts` nạp dotenv;
CLI restore khởi động API bằng cấu hình cô lập, tránh đường nạp đó.
Backup chỉ có Supabase Auth identity mà không có password_hash phù hợp cần kế
hoạch Auth riêng; không tạo user sau restore rồi gọi đó là bằng chứng đăng nhập.

## 6. Báo cáo và lỗi

CLI xuất JSON: status, stage, safe error code, backupKey (chứa thời điểm backup), smoke health/login/profile,
startedAt/endedAt/durationMs, restoreStartedAt/restoreEndedAt/restoreDurationMs,
tables expected/actual/status. URI/credentials/dữ liệu người dùng không xuất ra.
Smoke bổ sung trường `business` cho API workspace; không ghi body/id/name ra report.
JSON do launcher lưu có phiên bản schema, kết quả tổng, trạng thái cleanup của
cụm tạm và báo cáo `restore` đã lọc. Nếu dừng trước khi CLI có báo cáo, file ghi
giai đoạn/mã lỗi ở `failure`. Các trường chưa có bằng chứng được lược bỏ.
`cleanup` là `VERIFIED`, `NOT_CREATED` hoặc `UNVERIFIED`. Nếu ghi file thất bại,
launcher trả `REPORT_WRITE_FAILED` và exit khác 0.
Giữ JSON và phiên bản công cụ làm evidence nội bộ, chỉ báo PASS khi mọi bước đạt.
FAIL/BLOCKED đều exit khác 0, không chạy tiếp hoặc tự chọn bản cũ.

| Mã/tình huống | Hành động |
| --- | --- |
| HTTP_403 / NO_BACKUP / MARKER_INVALID | Kiểm tra quyền/prefix/manifest qua quy trình vận hành; không tạo backup mới để lấp bằng chứng |
| ARCHIVE_SIZE / ARCHIVE_CHECKSUM | Dừng, điều tra object; không bỏ check |
| APPROVED_ARCHIVE_REQUIRED / APPROVED_ARCHIVE_CHECKSUM | Kiểm tra đúng key Staging và SHA-256 từ bằng chứng đã duyệt trước khi chạy lại |
| PG_VERSION_MISMATCH / EXTENSION_UNSUPPORTED | Review client/server/extension trước phát triển adapter |
| EXTENSION_UNAVAILABLE / EXTENSION_NOT_PRELOADED / VAULT_NOT_CONFIGURED | Chuẩn bị cụm tạm có extension và cấu hình preload/khóa Vault đã duyệt |
| VAULT_VERIFICATION_FAILED | Dừng nghiệm thu, xác minh phương án cấp khóa Vault. Chỉ kiểm tra thành công/thất bại, không xuất dữ liệu Vault |
| UNSAFE_DESTINATION / DESTINATION_NOT_EMPTY | Dừng, chạy launcher mới; không xóa bảng để vượt guard |
| RESTORE_COMMAND_FAILED | Xem `restore.postgresError` trong JSON. Nếu là `MISSING_ROLE`, báo cáo chỉ bổ sung `restore.missingRole` khi tên trùng danh sách role Supabase công khai. Stderr, câu SQL, tên role tùy chỉnh và dữ liệu bản ghi không được đưa vào báo cáo. |
| APPROVED_NOLOGIN_ROLE_INVALID | Kiểm tra danh sách role công khai đã được duyệt cho đúng archive. Launcher tạo role sau khi xác minh cụm tạm, với `NOLOGIN`, không có membership, quyền quản trị hay khả năng bỏ qua RLS. |
| COUNT_MISMATCH / COUNTS_UNAVAILABLE | FAIL/BLOCKED; xem schema/định dạng archive, không sửa expected để PASS |
| API_AUTH BLOCKED/FAIL | Kiểm tra tài khoản test tại thời điểm backup và dependency auth; không mock |
| CLEANUP_FAILED | Không tự xóa ngoài scope, xác minh cluster đã dừng và đường dẫn canonical |

## 7. Bằng chứng đã thực thi — 26/11/2026

Windows PostgreSQL 18.6, source fixture 25/11/2026 02:17 UTC trong storage mock.
DB đích local disposable, run ID sinh ngẫu nhiên. Bắt đầu 13:29:30.861,
kết thúc 13:29:33.150 giờ Việt Nam; toàn luồng 2.288 ms, riêng restore 460 ms.
users/workspaces/boards/cards đều expected=1, actual=1, PASS; HTTP API/login/profile
thật PASS; integration 5/5 PASS; cluster đã dọn. Không có backup thật từ bucket.
Do đó **diễn tập Object Storage thực tế: NOT RUN; PBI-036 tổng thể: BLOCKED**.
Issue #19 chưa đọc được qua web/GitHub API, cần đối chiếu Lead sau.

Chạy lại bằng cluster mới lúc 13:36:35.030–13:36:36.654: integration 5/5 PASS,
restore 476 ms, toàn luồng 1.622 ms, bốn bảng đều 1/1; cluster đã dọn. Timestamp
25/11 trong object key là fixture giả, không phải thời điểm backup nguồn thật.

QA phát triển: 38 unit restore PASS; backend regression 1.005 PASS, 116 SKIP
(gồm integration cần opt-in); PostgreSQL suite riêng đã chạy, không tính skip
trong regression là bằng chứng integration. Typecheck/build PASS; lint exit 0.
TDD: core, runner và smoke lần đầu RED vì thiếu module; implementation đưa về
GREEN. Assertion nghiệp vụ của test hiện có không thay đổi.

Kiểm tra cuối sau bổ sung báo cáo smoke: 13:39:07.021–13:39:09.430 giờ Việt Nam,
restore 717 ms, toàn luồng 2.407 ms; 5/5 integration PASS, health/login/profile
đều PASS, bốn bảng 1/1, cleanup thành công. Unit cuối 38/38 PASS;
typecheck/build PASS; lint exit 0 chỉ có warning cũ; diff whitespace check PASS
cho cả file tracked và file mới. Chưa chạy mode `--storage-drill` với storage thật.

## 8. Dọn môi trường

Launcher luôn đóng pool và stop chính cluster bằng data directory đã xác minh;
chỉ xóa thư mục con OS temp có canonical path/prefix `flowboard-pbi036-` đúng và
không còn postmaster.pid. Runner xóa archive/snapshot trong thư mục riêng tương tự.
Không xóa object trong bucket. Nếu process bị kill/power loss, chỉ operator xác
minh cluster identity/data directory/port mới dừng cluster còn sót; không dùng wildcard
xóa temp, không stop PostgreSQL service của máy. Dữ liệu thật cần chính sách xử lý
ổ đĩa riêng; unlink file không phải cam kết secure erase.

## 9. Diễn tập độc lập và checklist bàn giao

Chưa có người thứ hai thực thi/nghiệm thu. Việc agent chạy lặp không thay thế
diễn tập độc lập. Người kiểm thử cần ghi tên hoặc mã người thực hiện, ngày/giờ,
phiên bản worktree (vì thay đổi chưa commit), phiên bản Node/pnpm/PostgreSQL,
lệnh đã chạy, scope nguồn/đích, JSON report đã loại thông tin nhạy cảm và cleanup.

Thực hiện theo thứ tự: đọc gap analysis → xác nhận quyền/evidence nguồn → build
→ chạy suite local mới → chỉ khi đủ điều kiện mới chạy storage drill → đối chiếu
counts với evidence nguồn độc lập → kiểm tra health/login/profile/business →
xác nhận cluster đã dọn → ghi PASS/FAIL/BLOCKED cho từng AC. Không tự cấp quyền,
tạo bucket, chạy backup Production hoặc bỏ guard nếu gặp lỗi. Nếu thiếu điều kiện,
ghi rõ NOT RUN; không ký nghiệm thu thay cho người khác.

Các dòng `pg_restore` trong mục 3 là mô tả argv do launcher cấp, không phải lệnh
để copy với placeholder nguyên văn. Các SELECT ở mục 4 được executor tự chạy bằng
kết nối disposable; không mở psql với URI dùng chung. Lệnh bucket thật trong mục 3
chưa được chứng minh trên dịch vụ thật. Phiên bản đã có trên máy rà soát là
Node 22.20.0, pnpm 12.15.0; workflow PBI-004 dùng pnpm 9, nên chưa khẳng định đã
kiểm tra runbook với mọi tổ hợp phiên bản.

## 10. Kết quả rà soát bổ sung — 26/11/2026

Smoke nghiệp vụ đã được kiểm tra RED → GREEN: suite PostgreSQL hiện có 7 tests,
7 PASS, 0 SKIP. Health/login/profile/workspace API đều chạy HTTP thật. Lượt GREEN
14:20:31.280–14:20:32.043 giờ Việt Nam: restore 233 ms, toàn luồng 762 ms,
bốn bảng expected=actual=1 từ fixture; cleanup thành công. Membership có sẵn
trước dump; test âm tính riêng tạm gỡ membership trong DB disposable và xác minh
business BLOCKED, sau đó khôi phục fixture.

Đã chạy lại build, unit backup/restore (88 PASS), typecheck và lint (exit 0, warning
cũ). Đã thử lệnh `--storage-drill` với bin nêu trong mục 3 khi thiếu cấu hình:
CLI trả FAIL CONFIGURATION/exit 1, cluster được dọn; đây là kiểm tra đường lỗi,
không phải restore từ Object Storage. Không chạy raw placeholder pg_restore hoặc
SELECT vào DB dùng chung. Các lệnh/kiểm tra còn phụ thuộc nguồn thật và người
thực hiện độc lập vẫn NOT RUN; chi tiết QA cuối cập nhật ở gap analysis.

Đã chạy đúng lệnh local có bin cụ thể ở mục 1 trên cluster mới: 7/7 PASS, 0 SKIP,
cleanup thành công; 14:24:08.619–14:24:09.384 giờ Việt Nam, restore 251 ms,
toàn luồng 765 ms, bốn bảng 1/1, health/login/profile/business PASS. Backend
regression cuối: 1.005 PASS, 118 SKIP; diff check file tracked và file mới PASS.
Không có nghiệm thu bởi người khác. Trạng thái toàn PBI vẫn BLOCKED.
