# PBI-036 — Đối chiếu AC và điều kiện bàn giao

Ngày rà soát: 26/11/2026, múi giờ Việt Nam. Nhánh `feature/PBI-036-restore-be`.
Trạng thái: **BLOCKED — CHƯA HOÀN THÀNH**, không phải READY FOR HANDOFF.

## Căn cứ và giới hạn

Đã đọc AGENTS.md, spec/runbook PBI-036, runbook/workflow và mã backup PBI-004,
mã restore và toàn bộ các test restore. Bảng dưới dùng AC01–AC04 trong brief
người dùng cung cấp. Issue #19 chưa truy cập được qua web; GitHub API ngoài sandbox
trả HTTP 404. HTTP 404 không chứng minh issue không tồn tại (có thể thiếu quyền).
Chưa có GitHub CLI hoặc kết nối GitHub được xác nhận. Không khẳng định đã
đối chiếu nội dung issue gốc. Không đọc `.env`, giá trị secret hay dữ liệu thật.

## Đối chiếu Acceptance Criteria

| Tiêu chí | Bằng chứng đã có | Khoảng trống thực tế | Trạng thái AC |
| --- | --- | --- | --- |
| AC01: lấy backup verified mới nhất từ bucket PBI-004 | Code tái sử dụng `verifiedKeys`/retention; test thứ tự run dạng số, bucket lỗi/trống, checksum, không fallback; integration tải qua storage mock | Chưa có endpoint/bucket/prefix/environment và quyền đọc trong process; chưa list được bucket thật. Chưa biết có backup hay không | BLOCKED |
| AC01: metadata, SHA-256, định dạng hợp lệ | Unit check size/hash/PGDMP/manifest; integration kiểm tra custom archive thật bằng pg_restore | Chưa có manifest/hash/phiên bản của backup thật để kiểm chứng | BLOCKED đối với nguồn thật |
| AC02: database trống, disposable; không ghi Staging/Production | Launcher tạo cluster loopback mới; guard kiểm tra host/port/role/DB/comment/cluster/canonical data_directory và đối tượng người dùng; 5 integration tests ở phiên trước PASS, cleanup thành công | Chưa có lượt restore backup thật vào môi trường này; Supabase temporary chưa được hỗ trợ | PASS với môi trường local giả lập nguồn; nguồn thật NOT RUN |
| AC03: bốn bảng tồn tại và số bản ghi khớp thời điểm backup | Lượt local trước: users/workspaces/boards/cards đều 1/1; kiểm tra quan hệ dữ liệu | `inspect()` lấy expected từ COPY trong chính archive; chưa có số liệu nguồn độc lập ở cùng snapshot. Manifest v1 không có counts hoặc snapshot identity | BLOCKED; counts từ archive không đủ nghiệm thu |
| AC03: API chạy với DB restore, health và API nghiệp vụ | HTTP thật: GET /health, POST /api/auth/login, GET /api/users/me và smoke mới GET /api/workspaces/:id bằng PostgreSQL repo/Argon2 thật; 7/7 integration PASS trong lượt này | Nguồn vẫn là fixture; chưa có backup thật. Membership được tạo trước dump, không thêm để đạt smoke sau restore | Local PASS có giới hạn; nguồn thật BLOCKED |
| AC03: đăng nhập bằng tài khoản kiểm thử hợp lệ | Fixture local có password_hash Argon2 từ trước dump; login/profile thật PASS | Chưa có tài khoản kiểm thử được cấp an toàn đã tồn tại trong backup thật; không được tạo account sau restore để thay bằng chứng | BLOCKED đối với nguồn thật |
| AC04: runbook đủ để thực hiện lại | Runbook có công cụ, cấu hình, launcher, restore/verification/auth/cleanup; phiên trước chạy lặp trên cluster mới | Cần kiểm tra lại lệnh hiện tại; chưa có người thứ hai diễn tập, chưa có bằng chứng bucket thật và snapshot nguồn | Chưa đạt đầy đủ |

Các trạng thái PASS của test/JSON hiện tại mô tả đường chạy kỹ thuật được test,
không thay thế kết luận nghiệm thu AC. Hiện runner vẫn có thể trả `status: PASS`
chỉ với counts lấy từ archive: đây là khoảng trống contract cần sửa sau review,
không được dùng output đó để báo READY FOR HANDOFF.

## Kiểm tra quyền và cấu hình nguồn thật

Chỉ kiểm tra sự hiện diện của tên biến, không đọc/in giá trị. Tại lần rà soát này,
cả 8 tên sau đều **không hiện diện trong process**:
`BACKUP_STORAGE_ENDPOINT`, `BACKUP_STORAGE_BUCKET`, `ATTACHMENT_BUCKET`,
`BACKUP_STORAGE_PREFIX`, `BACKUP_ENVIRONMENT`, `BACKUP_STORAGE_TOKEN`,
`RESTORE_TEST_EMAIL`, `RESTORE_TEST_PASSWORD`.

Workflow chỉ tham chiếu GitHub Environment variables/secrets, không chứng minh
chúng đã được cấp hay backup đã chạy. Không tìm secret trong file hoặc credential
store, không tự dùng token attachments. GitHub/Supabase plugin có trong danh mục
nhưng chưa được cài/kết nối tại thời điểm kiểm tra; không có quyền truy cập được
xác nhận. Supabase plugin mô tả SQL/project/auth, chưa chứng minh quyền Storage.

Vì vậy list/download/validation/restore của **backup thật: NOT RUN**. Không có
HTTP storage request nào được phát ra để đoán endpoint/bucket. Không tự tạo bucket,
backup mới, workflow run hay thay đổi hạ tầng.

## Đề xuất thay đổi contract — CHỜ LEAD PHÊ DUYỆT

Đây là phân tích thiết kế, chưa được triển khai và không cho phép chạy nguồn thật.

1. PBI-004 mở transaction `REPEATABLE READ READ ONLY` trên DB nguồn, gọi
   `pg_export_snapshot()` và giữ transaction đó mở đến khi dump hoàn tất.
2. Đếm `public.users/workspaces/boards/cards` trong chính transaction này; chạy
   `pg_dump --snapshot=<snapshot-id>` để archive và counts dùng cùng MVCC snapshot.
   Không lấy counts trước/sau dump bằng kết nối độc lập hay từ dữ liệu Production hiện tại.
3. Lưu manifest phiên bản mới với counts, phương pháp snapshot, thời gian quan sát,
   archive key/bytes/SHA-256 và nguồn gốc run. Snapshot ID không phải snapshot bền
   vững sau transaction; không được dùng timestamp một mình làm bằng chứng nhất quán.
4. Chỉ publish marker sau archive đã verify. Bảo vệ manifest bằng quyền phía server
   và provenance của run; SHA-256 archive không tự chứng minh counts độc lập đáng tin.
5. PBI-036 đối chiếu actual với counts nguồn đã được xác minh. Archive v1 vẫn có thể
   được kiểm tra kỹ thuật, nhưng thiếu evidence độc lập phải BLOCKED ở cấp nghiệm thu.
   Không bỏ qua bản mới nhất thiếu evidence để âm thầm chọn bản cũ.

Ảnh hưởng cần duyệt: `backup/pg.ts` (snapshot coordination và kết nối đọc),
`backup/runner.ts` (manifest version), `backup/storage.ts` (validator/retention),
restore core/runner/CLI/report, tests backup/restore, fixture và hai runbook.
Retention hiện chỉ nhận schemaVersion=1; thêm version mà không cập nhật có thể
làm backup mới không được giữ. Cần test tương thích v1/v2 và migration vận hành.
Đếm COUNT(*) tăng I/O và giữ snapshot lâu hơn, có thể ảnh hưởng vacuum/bloat;
cần timeout, rollback/finally, đánh giá dung lượng và quyền SELECT/snapshot thực tế.
Không mở rộng quyền ghi DB nguồn; không chạy backup Production trong task này.

Thiết kế dựa trên tài liệu PostgreSQL 18: [pg_dump --snapshot](https://www.postgresql.org/docs/18/app-pgdump.html)
và [pg_export_snapshot](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-SNAPSHOT-SYNCHRONIZATION).
Đây là đề xuất kỹ thuật, chưa phải bằng chứng adapter snapshot đã chạy. Counts
phải dùng cùng role/phạm vi dữ liệu với dump; không chấp nhận counts bị RLS lọc
một phần hoặc thiếu quyền đọc. Nguồn gốc manifest cần được review theo ACL thực tế.

Backup cũ không thể được bổ sung counts đáng tin từ Production hiện tại. Nếu Lead
có audit/count evidence độc lập được ghi tại cùng snapshot và gắn chắc với archive
cụ thể, cần review định dạng/provenance trước tích hợp; không tự giả định evidence tồn tại.

Assertion cần Lead duyệt thay đổi: test runner/integration hiện mong PASS khi
chỉ có manifest v1 và expected từ COPY. Cần yêu cầu BLOCKED khi thiếu evidence độc
lập, và PASS chỉ khi snapshot counts/provenance hợp lệ. Không sửa assertion hiện
có hoặc mở rộng PBI-004 trước khi nhận phê duyệt theo AGENTS.md và yêu cầu lần này.

## Lead cần cung cấp để gỡ chặn

- Quyền đọc Issue #19 hoặc nội dung AC gốc để đối chiếu.
- Cấu hình endpoint/bucket/prefix/environment đã xác nhận và quyền private bucket
  metadata/read/list qua môi trường chạy an toàn; không paste token/password vào chat.
- Xác nhận archive verified thực có sẵn; cho phép xử lý archive trong cluster local
  cô lập nếu chứa dữ liệu nhạy cảm. Không yêu cầu tạo backup Production mới.
- Evidence counts độc lập của đúng snapshot/archive, hoặc phê duyệt thiết kế và
  phạm vi nâng contract ở trên. Việc nâng code không tự tạo evidence cho backup cũ.
- Tài khoản kiểm thử đã có trong backup, được cấp qua kênh an toàn cho tiến trình,
  không cung cấp mật khẩu cho agent đọc/in.
- Người kiểm thử độc lập và biên bản diễn tập (ngày, phiên bản commit/worktree,
  lệnh, scope nguồn/đích, status/counts/timings/cleanup, lỗi). Chưa có người thứ hai.

## QA của lượt rà soát hiện tại

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| TDD smoke nghiệp vụ | RED: 2 test mới thất bại vì thiếu business check; GREEN: 7/7 integration sau sửa implementation |
| Unit backup + restore | PASS 88/88 trên 9 files (restore 38, backup 50) |
| PostgreSQL integration | PASS 7/7, 0 skip; PostgreSQL 18.6 mới, cluster đã dọn |
| API/auth local | PASS health/login/profile/business qua HTTP thật; thiếu membership được BLOCKED |
| Counts local | users/workspaces/boards/cards đều 1/1; expected vẫn lấy từ archive, không đủ AC03 độc lập |
| Restore backup thật | NOT RUN/BLOCKED vì chưa có cấu hình/quyền/evidence counts nguồn |
| Runbook --storage-drill thiếu cấu hình | Đã chạy lệnh với đường dẫn bin cụ thể: CLI FAIL CONFIGURATION, exit 1 như dự kiến; local cluster đã dọn, không gọi storage thật |
| Typecheck | PASS, exit 0 |
| Lint | PASS, exit 0; 6 warning cũ ngoài thay đổi lần này |
| Build | PASS, exit 0 |
| Backend regression | PASS: 1.005 tests, 118 SKIP; 74 files PASS, 12 SKIP; 97,50 giây. Skip không phải bằng chứng integration |
| Git diff check | PASS cho file tracked và file mới; chỉ cảnh báo LF/CRLF của Git |
| Diễn tập bởi người khác | NOT RUN; không có người kiểm thử độc lập được xác nhận |

Lượt GREEN local: 14:20:31.280–14:20:32.043 ngày 26/11/2026 giờ Việt Nam,
toàn luồng 762 ms, restore 233 ms. Object key mang timestamp fixture
25/11/2026 02:17 UTC; không phải bằng chứng thời điểm backup thật.

Đã chạy đúng nguyên văn lệnh local trong runbook với bin
`C:/Program Files/PostgreSQL/18/bin`: 7/7 PASS, 0 SKIP trên cluster mới, cleanup
thành công. Lượt này 14:24:08.619–14:24:09.384, restore 251 ms, toàn luồng 765 ms;
health/login/profile/business PASS, bốn bảng đều 1/1. Đây vẫn là agent tự diễn tập
trên fixture, không phải diễn tập bởi người thứ hai hoặc từ Object Storage thật.

Giới hạn coverage: test TC18/19/21 hiện mock tiến trình reject và kiểm tra option
timeout; chưa chứng minh timeout/kill giữa chừng bằng tiến trình OS thật. TC16/31
kiểm tra error redaction và libpq env/argv bằng dữ liệu giả; chưa có lượt report
nguồn thật để kiểm tra. Thứ tự backup theo key PBI-004 giả định uploader/clock và
ACL bucket đáng tin; không phải chứng thư xác thực thời gian độc lập. Không lấy
tên TC hoặc test PASS làm bằng chứng cho phần chưa chạy.

Các kết quả phiên trước trong runbook được giữ là lịch sử, không ghi lại thành
kết quả mới. Restore backup thật và nghiệm thu độc lập luôn NOT RUN cho đến khi
các điều kiện trên được đáp ứng. Các assertion nghiệp vụ hiện có giữ nguyên;
chỉ thêm hai test business và bổ sung membership fixture tại nguồn trước dump.
