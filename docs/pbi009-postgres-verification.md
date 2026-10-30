# PBI-009 — Kiểm chứng PostgreSQL disposable local

Ngày 30/10/2026. Lệnh: `pnpm.cmd --filter @flowboard/api test:pbi009:local`.
Kết quả thực tế: **12/12 pass trên PostgreSQL 18.6**, không skip. Launcher
đã dừng cluster và xóa thư mục tạm sau lần chạy thành công.

## Guard và cách tái hiện

`scripts/test-pbi009-local.ts` được compile bằng tsconfig riêng rồi chạy bằng
Node, không load dotenv. Mỗi lần chạy dùng initdb tạo data directory ngẫu nhiên
trong thư mục tạm, pg_ctl khởi động server chỉ listen `127.0.0.1` trên port
ngẫu nhiên. Binary mặc định Windows: `C:/Program Files/PostgreSQL/18/bin`.
Không cần và không đọc mật khẩu; cluster tạm dùng trust trên loopback, không
thay cấu hình hay kết nối cluster đã có. Đây không phải cấu hình production.

Launcher kiểm tra data_directory thực tế khớp directory vừa tạo trước khi tạo
database `flowboard_test_pbi009_<UUID>`. Guard yêu cầu đúng user local tổng hợp,
loopback, port, database khớp run ID, NODE_ENV=test và explicit opt-in. Test
kiểm tra current_database, địa chỉ server và marker run ID trước mọi DDL.
Không nhận DATABASE_URL/AUTH_TEST_DATABASE_URL có sẵn, không đọc .env hay PG*
settings. Child test chỉ nhận allowlist biến hệ thống cần chạy Node/Windows
và cấu hình disposable do launcher tự tạo. Guard unit test có getter trap xác
nhận không đọc DATABASE_URL, AUTH_TEST_DATABASE_URL, PGHOST/PGPASSWORD/PGSERVICE.
Launcher cũng tự re-exec bằng allowlist trước khi import pg/tạo maintenance
client, tránh fallback ngầm của driver vào PG* ambient của process ban đầu.

Các khóa/credential auth trong test đều là dữ liệu tổng hợp do test tạo. API
dùng bộ verify JWT hiện có và kiểm tra user tồn tại trong PostgreSQL thật.
Không chạy server entrypoint production vốn nạp cấu hình môi trường.

Sandbox Windows ban đầu chặn pg_ctl tạo restricted token (error 87); lần chạy
thành công dùng launcher ngoài sandbox với cùng guard. Lỗi setup đầu tiên
được báo failed suite, không coi 12 test chưa chạy là pass. Đã chuẩn hóa câu
truy vấn địa chỉ bằng host(inet_server_addr()) vì inet::text chứa /32; giữ
nguyên assertion loopback 127.0.0.1 và toàn bộ assertion nghiệp vụ.

Teardown đóng app/pool, dừng đúng cluster vừa tạo, kiểm tra đường dẫn tuyệt
đối nằm trực tiếp trong thư mục tạm với prefix riêng trước khi xóa đệ quy.
Nếu không xác nhận dừng được server, giữ directory và báo lỗi cleanup.

## Nền dữ liệu và đối chiếu 008

`tests/pbi009-postgres.test.ts` sinh DDL test từ metadata Drizzle hiện tại của
users, workspaces, boards, board_members. Không chạy SQL 009 cũ, artifact
board-children.sql, db:push hay migration journal. Schema tạo trong DB mới là
**test harness theo schema hiện tại**, không phải migration production được duyệt.

Board giữ workspace_id bắt buộc/FK Workspace, default UUID/timestamps;
membership giữ PK (board_id,user_id), FK Board/User cascade, CHECK role.
Repository Board 008 thực sự tạo Board và Admin membership trong transaction.
Test kiểm tra catalog cột/default/nullability/constraints, thực thi vi phạm
FK/CHECK/NOT NULL và truy vấn bản ghi đã commit để đối chiếu repository/schema.
Không tạo boards/board_members theo draft 009 hay policy/membership thứ hai.

## Mười hai trường hợp thật

| Test trong pbi009-postgres.test.ts | Bằng chứng thật |
| --- | --- |
| matches actual Board 008 columns… | Catalog khớp schema, default hoạt động, FK/CHECK/NOT NULL được DB cưỡng chế; không có lists/cards |
| adds/removes real membership… | Admin thêm/xóa member, default Member; duplicate 409 giữ role cũ; user không tồn tại 404 |
| role commits immediately… | Cùng JWT: Member bị chặn quản lý → Admin được ghi → Observer bị chặn nhưng đọc được → bị remove thì đọc 403 |
| blocks self deletion/demotion… | 403 tự xóa/hạ xuống Member/Observer, cả UUID chữ hoa và khi có Admin thứ hai; role giữ Admin |
| returns real 401/403/404… | Thiếu JWT 401; Member/Observer/Guest ghi 403; Guest đọc 403; Board/membership thiếu 404, không đổi DB |
| deletes Board and its real membership… | Admin xóa Board thật, membership cascade thật; Workspace còn nguyên |
| rolls back a real mutation… | UPDATE đã chạy trong transaction nhưng chưa commit không lộ sang connection khác; throw rồi rollback, role cũ còn, thao tác sau vẫn chạy |
| API reports failure… | Trigger PostgreSQL cố ý reject UPDATE; API trả 503, không trả thành công giả; DB rollback giữ role |
| production default does not mount… | DB hoàn toàn không có List/Card; 6 route con trả đúng API-not-found 404; Board API vẫn 200 |
| revocation first / changeRole | Transaction A đổi role nhưng giữ khóa, B ghi chờ khóa được thấy qua pg_stat_activity; A commit → B đọc quyền mới, 403, không thêm member |
| revocation first / removeMember | Tương tự nhưng A xóa membership; B bị 403 sau commit và không ghi |
| write first | A có quyền ghi membership, giữ khóa trước; B thu hồi quyền thực sự chờ; A commit rồi B commit; bản ghi A tồn tại, ghi tiếp bằng quyền cũ bị 403 |

Concurrency dùng hai transaction/connection thật, barrier tại callback sau
nghiệp vụ nhưng trước COMMIT và kiểm tra wait_event_type=Lock của PostgreSQL.
Không chỉ dựa vào sleep hay thứ tự Promise. Dùng thao tác quản lý membership
của user được nâng tạm lên Admin làm thao tác ghi thật có sẵn trên nền 008;
**không đại diện cho tạo/sửa List/Card**. Mọi writer qua service phải cùng dùng
khóa dòng Board. Ghi SQL trực tiếp ngoài service không thuộc bảo đảm này.

## Production và phần chờ nền 010/011

`index.ts` chỉ truyền repository, không bật boardListCardFixtures. Registrar
mount 5 route Board/membership mặc định; 6 route List/Card chỉ bật explicit
fixture flag khi NODE_ENV=test, môi trường khác bị từ chối. Test production
inventory kiểm tra cả method/path và không chỉ suy ra từ response 404.

List/Card đã chuyển khỏi `src/db/schema.ts` sang
`tests/authorization/list-card.schema.fixture.ts`; draft SQL giữ nguyên, chưa
được thực thi hoặc đăng ký journal. Các nhánh SQL List/Card chuẩn bị trong
repository hiện chưa được xác minh trên PostgreSQL và không có route production.

| Scenario PO | Phần đã có bằng chứng PostgreSQL thật | Phần còn fixture / chờ 010/011 |
| --- | --- | --- |
| Admin quản lý Board/thành viên | Thêm/xóa member và xóa Board/cascade | Background List/Card chỉ seed fixture |
| Member tương tác List/Card | 403 Board/membership của Member | Toàn bộ CRUD List/Card cần schema/migration 010/011 |
| Observer chỉ đọc | Đọc Board và chặn quản lý membership/Board | Từ chối thao tác trên List/Card vẫn test bằng fixture |
| Nonmember truy cập/thao tác | Đọc/ghi Board và membership bị 403 | Truy cập List/Card vẫn fixture |
| Thay đổi role | UPDATE/commit thật, cùng JWT đọc quyền mới; concurrency thật với ghi membership | Downgrade/upgrade rồi tạo List trong feature PO vẫn fixture |
| Admin tự xóa/hạ quyền | PostgreSQL/API thật 403, role giữ nguyên | Background List/Card chỉ fixture |
| Admin tương tác List/Card | Chưa kiểm chứng CRUD con thật | Toàn bộ chuỗi CRUD phụ thuộc 010/011 |
| Tài nguyên không tồn tại | Board/membership thật 404 | Missing List/Card là fixture; production hiện trả route-not-found 404, không coi là resource-404 tích hợp |

Feature PO giữ nguyên so với local main; Gherkin vẫn chạy đủ 8 scenario/157
lượt step trong chế độ fixture explicit. Không thay assertion để phù hợp việc
production chưa mount API con. Cần schema/migration 010/011 được duyệt trước
khi bỏ fixture flag và kiểm chứng các scenario đó trên DB thật.

## Regression và blocker còn lại

- PostgreSQL local disposable: 12/12 pass; không kết nối Supabase hay DB thật.
- Authorization + Board không DB: 168/168 pass (gồm Gherkin 10, guard disposable 9,
  production inventory 2). Guard và assertion nghiệp vụ cũ được giữ nguyên;
  scripted schema test chỉ đổi import sang schema fixture.
- Regression API: 247 pass, đúng 7 lỗi diagnostics baseline, không sửa ngoài phạm vi.
- Regression web: 8/8 pass; typecheck, lint/build, diff check pass; warning unused
  params trong middleware.test.ts vẫn là warning cũ.

Chưa kiểm chứng migration/deployment Board 008: journal local chưa có migration
Board tương ứng, cần công việc reconcile/catalog được phép riêng. Chưa có
schema/migration List/Card 010/011 được duyệt; không triển khai artifact thay
cho phê duyệt đó. Không tuyên bố tích hợp List/Card production hay pass toàn
bộ feature PO trên PostgreSQL. Không sửa 7 lỗi diagnostics, không Git ghi.
