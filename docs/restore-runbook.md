# PBI-036 — Diễn tập khôi phục PostgreSQL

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
Chỉ hỗ trợ extension plpgsql; extension khác trả BLOCKED trước restore. Supabase
temporary project chưa được adapter này hỗ trợ; không nới guard để thử kết nối.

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
| BACKUP_STORAGE_TOKEN | Quyền bucket metadata/read/list; không cấp write/delete |
| BACKUP_STORAGE_BUCKET | Bucket private backup, khác attachments |
| ATTACHMENT_BUCKET | Tên bucket attachments dùng để chặn trùng |
| BACKUP_STORAGE_PREFIX | Prefix PBI-004, không có slash cuối |
| BACKUP_ENVIRONMENT | `staging` hoặc `prod` chỉ định **nguồn archive**, không phải DB đích |
| RESTORE_TEST_EMAIL / RESTORE_TEST_PASSWORD | Tài khoản kiểm thử được duyệt đã tồn tại trong backup |

Không cấp BACKUP_DB_URL/DATABASE_URL, không chạy lệnh backup để tạo bằng chứng.
Token service role rộng không đáp ứng mục tiêu least privilege; operator cần xác
minh ACL/RLS thực tế. HTTP POST chỉ được dùng cho endpoint **list**, không upload.
Nếu backup chứa dữ liệu thật thì phải có phê duyệt xử lý dữ liệu trước diễn tập;
phiên triển khai này chỉ dùng fixture giả, chưa truy cập dữ liệu thật.

## 3. Chạy restore từ bucket vào cluster mới

Lệnh dưới là hướng dẫn kỹ thuật, **chưa được chạy với nguồn thật**. Chỉ thực hiện
sau khi operator cấp cấu hình đúng scope, có evidence counts nguồn độc lập và
quyết định nghiệm thu được Lead duyệt. Hiện process chưa có cấu hình storage nên
chưa biết bucket có backup hay không:

```powershell
pnpm --filter @flowboard/api build
pnpm --filter @flowboard/api test:pbi036:local 'C:/Program Files/PostgreSQL/18/bin' --storage-drill
```

Mode này không tạo fixture/backup. Launcher tạo DB trống `flowboard_restore_<id>`,
comment `pbi036:<id>` rồi gọi CLI `pnpm --filter @flowboard/api restore` tương đương
với `RESTORE_DB_URL`, `RESTORE_DISPOSABLE_ID`, `RESTORE_DATA_DIRECTORY`,
`BACKUP_PG_BIN` do launcher cấp nội bộ. Không tự đặt URI trỏ tới DB có sẵn.
Timeout CLI tổng 15 phút, pg_restore tối đa 10 phút. Không chạy cron/workflow.

CLI xác minh actual host/port, role, database, cluster name, canonical data directory
và comment; DB không có user relation/routine/type/schema/extension ngoài whitelist.
Trước restore kiểm tra lại. Không dùng `--clean`, `--create` hoặc xóa schema.
Lệnh thực tế của executor (connection qua libpq env, không có URI trong argv):

```text
pg_restore --list <private-temp-archive>
pg_restore --data-only --file <private-temp-snapshot.sql> <private-temp-archive>
pg_restore -w --dbname <disposable-db-name> --single-transaction --exit-on-error --no-owner --no-acl <private-temp-archive>
```

## 4. Cách chọn và kiểm chứng

PBI-004 list hết các trang dưới `<prefix>/<environment>/`, chỉ nhận tên archive
UTC hợp lệ và `.verified.json` đúng manifest v1. Sort timestamp, run ID và attempt
dạng số giảm dần. Bucket trống, lỗi quyền, metadata lỗi, size sai hoặc archive mới
nhất hỏng đều FAIL; không tự fallback sang bản cũ. SHA-256 đối chiếu bytes đã tải,
không dùng ETag. Không có chứng thư/signature độc lập: tin cậy phụ thuộc ACL bucket.

PBI-004 chưa có row-count metadata. Executor trích COPY text từ **chính archive**,
đếm đủ bốn block `public.users/workspaces/boards/cards` trước restore. Không đối
chiếu Production hiện tại. Thiếu/duplicate/incomplete block hoặc định dạng INSERT
không được hỗ trợ trả BLOCKED `COUNTS_UNAVAILABLE`, không giả định zero.

Đây chỉ là đối chiếu nội bộ archive/restore. Để đạt AC03, cần thêm counts nguồn
được ghi nhận độc lập trong cùng snapshot với pg_dump và gắn với đúng archive.
Hiện chưa có evidence này; không chạy COUNT trên Production hiện tại để bổ sung
cho backup cũ. Thiết kế nâng manifest/snapshot và ảnh hưởng retention đã được ghi
trong gap analysis, chưa triển khai khi chưa có phê duyệt.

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
Giữ JSON và phiên bản công cụ làm evidence nội bộ, chỉ báo PASS khi mọi bước đạt.
FAIL/BLOCKED đều exit khác 0, không chạy tiếp hoặc tự chọn bản cũ.

| Mã/tình huống | Hành động |
| --- | --- |
| HTTP_403 / NO_BACKUP / MARKER_INVALID | Kiểm tra quyền/prefix/manifest qua quy trình vận hành; không tạo backup mới để lấp bằng chứng |
| ARCHIVE_SIZE / ARCHIVE_CHECKSUM | Dừng, điều tra object; không bỏ check |
| PG_VERSION_MISMATCH / EXTENSION_UNSUPPORTED | Review client/server/extension trước phát triển adapter |
| UNSAFE_DESTINATION / DESTINATION_NOT_EMPTY | Dừng, chạy launcher mới; không xóa bảng để vượt guard |
| RESTORE_COMMAND_FAILED | Có thể timeout/exit/signal; kiểm tra công cụ trên fixture local, không in raw stderr chứa dữ liệu |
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
