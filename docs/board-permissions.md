# PR #70 — Phân quyền Board theo feature PO

Ngày kiểm tra: 30/10/2026. Nhánh `feature/PBI-009-phan-quyen-be`, HEAD ban đầu
`7e95950`, working tree ban đầu sạch. Thực hiện theo requested changes được
cung cấp trong yêu cầu. Không đọc được review GitHub trực tiếp: máy không có
`gh`, và truy cập trang PR qua công cụ web không tải được nội dung.

Đã kiểm chứng tiếp trên **PostgreSQL disposable local 18.6: 12/12 pass**,
chỉ với schema auth/Workspace/Board 008; không tạo bảng List/Card. Báo cáo
chi tiết: [kiểm chứng PostgreSQL PBI-009](pbi009-postgres-verification.md).
Production mặc định chỉ mount Board/membership; route List/Card bị giới hạn
trong fixture test chờ nền 010/011.

## Nguồn yêu cầu và phạm vi

Nguồn chính thức duy nhất là [phan_quyen.feature](features/phan_quyen.feature)
của PO trên local `main`, commit `f7410173ec55d6b00999537e42841c0de3513ac4`.
`origin/main` local cùng commit. File feature giữ nguyên so với `main`;
không fetch vì yêu cầu cấm Git ghi. Không khẳng định đã xác minh HEAD GitHub.
Đã xóa feature guard riêng theo yêu cầu lead.

Runner `apps/api/tests/authorization/gherkin.test.mts` đọc trực tiếp feature
chính thức bằng Cucumber Parser/compile. Chạy 8 scenario, mỗi scenario có đủ
9 Background step, tổng 157 lượt step (85 scenario step + 9 × 8 Background).
Không dispatch theo tên scenario. `gherkin.world.ts` ánh xạ từng câu Given,
When, Then và And; keyword không quyết định việc thực thi, nên cả câu
`When "Admin User" đang đăng nhập` trong scenario cuối cũng được xử lý.
Mọi action/suffix/step chưa hỗ trợ đều throw rõ ràng; lỗi ghi tên scenario,
chỉ số và nội dung step. Không có skip/pending hay kết quả trả sẵn theo scenario.
Hai test bổ sung kiểm tra inventory/Background và lỗi mapping, tổng 10 test runner.

## Mapping scenario → test/code

Mỗi hàng chạy trong `gherkin.test.mts` bằng đúng tên scenario PO, qua
`FeatureWorld.step/action` → API thật trong `memberApi.ts` →
`createBoardOperations.run` → guard/policy hiện có → **repository fixture có trạng thái**.
Then kiểm tra HTTP response và trạng thái fixture; bước lỗi kiểm tra dữ liệu
không đổi. Background chỉ seed dữ liệu tổng hợp, không gọi API tạo Board.

| Scenario PO | API và code nghiệp vụ được thực thi | Bằng chứng / giới hạn |
| --- | --- | --- |
| Admin có toàn quyền quản lý Board và thành viên | POST members → `addMember`; DELETE members → `removeMember`; DELETE Board → `deleteBoard` | Kiểm tra member/role mới, member đã xóa, Board đã xóa trong fixture; SQL từng thao tác được test riêng |
| Member có quyền tương tác với List và Card nhưng không thể xóa Board hoặc quản lý thành viên | `createList`, `createCard`, `updateCard`, `deleteCard`, `deleteList`; từ chối `deleteBoard`, `addMember`, `changeRole`, `removeMember` | Chuỗi CRUD fixture kiểm tra tên/List cha/mô tả/xóa; 403 và dữ liệu không đổi cho thao tác bị cấm |
| Observer chỉ có quyền đọc và bị chặn mọi thao tác tạo/sửa/xóa | GET Board → `readBoard`; từ chối tạo List, sửa List/Card, xóa Card, thêm member, xóa Board | Đọc payload Board đúng; tất cả thao tác ghi trong feature trả 403, không đổi fixture |
| Người dùng không phải thành viên cố gắng truy cập hoặc thao tác | Guest JWT hợp lệ nhưng không có `board_members`; GET Board, tạo List, xóa Board, sửa Card, xóa List | Mọi thao tác trả 403, không suy quyền từ Workspace/actor payload |
| Thay đổi vai trò của người dùng | PATCH members → `changeRole`; gọi POST lists bằng danh tính vừa đổi role | Đọc role mới; downgrade bị 403, upgrade tạo List thành công; test API bổ sung dùng lại cùng token trước/sau đổi role và xóa membership |
| Admin cố gắng xóa chính mình hoặc hạ cấp vai trò của chính mình | `removeMember` / `changeRole`, kiểm tra self trước writer trong service | Cả hai trả 403, membership giữ nguyên; test bổ sung cả Observer downgrade và trường hợp có Admin thứ hai |
| Admin có toàn quyền tương tác với List và Card | `createList`, `createCard`, `updateCard`, `deleteCard`, `deleteList` | Kiểm tra trạng thái fixture qua toàn chuỗi; repository SQL có test riêng cho từng lệnh |
| Người dùng cố gắng thao tác với tài nguyên không tồn tại | `updateList`, `deleteCard`, `deleteBoard`; service kiểm tra tồn tại trước guard | 404 cho cả ID opaque trong feature; repository test kiểm tra UUID không hợp lệ không đi vào truy vấn UUID-cast |

## Policy, lựa chọn triển khai và hợp đồng lỗi

Chỉ có một policy tại `authorization/policy.ts` và một membership Board tại
`db/schema.ts` (`board_members` của 008). Không fallback role Workspace,
người tạo hay claim role trong JWT. Admin dùng toàn bộ action đã khai báo;
Member được đọc và tạo/sửa/xóa List/Card; Observer chỉ được đọc; nonmember
không được truy cập. Action mới mặc định bị từ chối.

Các lựa chọn dưới đây giải thích câu chữ mơ hồ, không sửa feature:

- Admin tự xóa hoặc tự hạ xuống Member/Observer: chọn **403**, áp dụng kể cả
  khi Board có Admin khác. Tự gán lại Admin được phép. Admin đang thao tác có
  thể đổi/xóa member khác; quy tắc self bảo đảm người đang quản lý vẫn là Admin.
  User ID được chuẩn hóa chữ thường trước so sánh self vì UUID PostgreSQL không
  phân biệt hoa/thường; test có cả URL UUID chữ hoa để ngăn bypass.
- Câu thêm thành viên không nêu role: mặc định **Member**; user đích phải tồn
  tại. Thêm người đã là member trả 409, không upsert role để tránh đường vòng
  hạ quyền chính mình. API dùng userId, tên hiển thị trong feature được fixture
  ánh xạ sang user UUID tổng hợp, không dò người dùng thật theo tên không duy nhất.
- Đổi role dùng permission assignment Admin-only `board.member.add` hiện có,
  cùng với lúc gán role ban đầu. `changeRole` là operation riêng, không tạo
  policy hay bảng membership thứ hai; không mở quyền Member quản lý thành viên.
- Tài nguyên thiếu trả **404** ở service nghiệp vụ, gồm Board/List/Card,
  List cha bị thiếu và membership đích cần đổi/xóa. Chọn ưu tiên kiểm tra tồn
  tại sau authentication, trước authorization; vì thế tài nguyên thiếu trả 404
  cho cả nonmember đã xác thực. Tài nguyên tồn tại nhưng sai Board trả 403.
- Guard lõi giữ hành vi fail-closed 403 khi reader thiếu/sai dữ liệu hoặc
  target sai; các unit test cũ về hợp đồng guard vẫn có ích và không bị sửa.
  API bổ sung precheck tồn tại trong cùng transaction để đáp ứng 404 của PO.
- Không có actor/token hợp lệ trả 401; input không hợp lệ trả 400; reader/write
  lỗi trả 503 qua error handler hiện có. Không trả chi tiết lỗi DB ra response.
- Từ “toàn quyền” của Admin áp dụng cho thao tác được feature/policy liệt kê;
  chưa có chuyển quyền sở hữu, rời Board hay wildcard cho tính năng tương lai.

## API, auth và persistence

`app.ts` mount `registerMemberRoutes` khi có `boardOperationsRepo`;
`index.ts` cung cấp repository PostgreSQL bằng pool hiện có. Hook dùng
`app.authenticate`, lấy `request.userId` do bộ xác thực access JWT hiện có
thiết lập. Không nhận principal từ body/header tự khai. Service luôn kiểm tra
quyền trước writer, kể cả khi gọi trực tiếp không qua HTTP.

`boardListCardFixtures` mặc định không bật; `index.ts` không truyền cờ này.
Chỉ `gherkin.world.ts` bật fixture khi `NODE_ENV=test`; registrar từ chối
cờ fixture ở môi trường khác. Các route List/Card trong bảng dưới đây vì vậy
**chỉ là route fixture cho feature PO**, chưa phải API production đã triển khai.

| Method | Route | Operation |
| --- | --- | --- |
| GET / DELETE | `/api/boards/:boardId` | Đọc / xóa Board |
| POST | `/api/boards/:boardId/members` | Thêm thành viên, body userId/role |
| PATCH / DELETE | `/api/boards/:boardId/members/:userId` | Đổi role / xóa thành viên |
| POST | `/api/boards/:boardId/lists` | Tạo List, body name |
| PATCH / DELETE | `/api/boards/:boardId/lists/:listId` | Đổi name / xóa List |
| POST | `/api/boards/:boardId/lists/:listId/cards` | Tạo Card, body name |
| PATCH / DELETE | `/api/boards/:boardId/cards/:cardId` | Đổi description / xóa Card |

POST thành công trả 201, đọc/sửa/xóa trả 200 với `{ data }`. Response thành
công lấy từ bản ghi repository thực hiện, không có handler `{ ok: true }` giả.

`operations.repository.ts` thực hiện SQL tham số hóa, dùng `boards` và
`board_members` hiện có, không dựng lại schema Board. Mỗi operation mở một
transaction trên cùng pg client, khóa dòng Board bằng `FOR UPDATE`, rồi đọc
tài nguyên/membership, kiểm tra quyền, ghi và COMMIT. Lỗi ROLLBACK và release
client. Đổi role và thao tác ghi đều phải đi qua điểm khóa này; quyền không
cache theo JWT. Board read cũng dùng khóa này, chấp nhận tuần tự hóa để giữ
contract đơn giản. Việc ghi trực tiếp ngoài service không được cơ chế này bao phủ.

Mô hình List/Card chưa duyệt đã chuyển sang
`tests/authorization/list-card.schema.fixture.ts`, không nằm trong schema
production hay migration generation. Fixture có FK cascade Board → List → Card,
cột description; SQL nhánh chưa phát hành ánh xạ API name sang title và giới
hạn Board cha. Chưa thực thi bất kỳ DDL hay SQL nghiệp vụ List/Card trên DB.

## Các tầng kiểm thử và kết quả

| Kiểm tra | Kết quả | Ý nghĩa |
| --- | --- | --- |
| `pnpm.cmd --filter @flowboard/api test:gherkin` | 10/10 pass | 8 scenario chính thức + 2 kiểm tra runner; API/auth/service thật, storage fixture |
| `pnpm.cmd --filter @flowboard/api test:pbi009:local` | 12/12 pass, PostgreSQL 18.6 thật | Cluster mới loopback có guard/marker, không dùng cấu hình DB hiện có; tự dọn sau test |
| `pnpm.cmd --filter @flowboard/api exec vitest run tests/authorization tests/boards` | 168/168 pass, 11 file | Giữ nguyên guard/Board; thêm guard disposable 9 và production inventory 2; không gồm 12 test DB chạy riêng |
| `pnpm.cmd test` | 247 pass / 7 fail, tổng 254 | Regression API; 7 lỗi baseline bên dưới, không có lỗi mới |
| `pnpm.cmd --filter web exec vitest run src` | 8/8 pass | Regression web, chạy riêng vì web chưa khai báo script test |
| `pnpm.cmd typecheck` | Pass | Script hiện tại chạy API; web được TypeScript kiểm tra trong build |
| `pnpm.cmd lint` | Pass, 1 warning cũ | `middleware.test.ts:7`, unused `params`; không đổi test để xóa warning |
| `pnpm.cmd build` | Pass API + web | TypeScript API/web và Vite build |
| `git diff --check` | Pass | Không lỗi whitespace |
| `git diff --exit-code main -- docs/features/phan_quyen.feature` | Pass | Feature PO giữ nguyên |

Guard/middleware test cũ giữ nguyên. Test mới bổ sung kiểm tra 401 trên mọi
route, JWT không hợp lệ, forged headers/body, input Zod, quyền thay đổi ngay
với cùng token, self protection, cross-Board, missing membership, duplicate,
default role và write failure. SQL tests gọi repository sản phẩm qua pg client
scripted để kiểm tra lệnh/tham số, thứ tự khóa → quyền → ghi, COMMIT/ROLLBACK,
client release và tránh UUID-cast cho ID opaque. Chúng **không thực thi SQL**.
Board integration cũ cũng chỉ dùng Drizzle/client giả, không PostgreSQL.
`pbi009-postgres.test.ts` mới dùng PostgreSQL thật và repository/API thật,
không thay thế assertion nghiệp vụ bằng kết quả fixture. Test DB chạy riêng,
không bị âm thầm skip khi thiếu cấu hình: lệnh trực tiếp thiếu launcher fail guard.

Các lỗi trong fixture mới khi phát triển được sửa ở cách tạo request/dispatch
SQL giả, giữ nguyên các assertion về HTTP, SQL và rollback. Không sửa test cũ
hay bỏ expectation để tạo kết quả xanh.

### Bảy lỗi baseline báo riêng

Đã tái hiện **trước khi sửa**: 222 pass / 7 fail (229 test). Sau sửa vẫn đúng
7 lỗi ở `tests/diagnostics.test.ts:58`, không thay file test hay logic logging.
HTTP vẫn trả 503 generic nhưng log event `request_failed` thiếu `step` và
`code: '42703'` mà test kỳ vọng:

| Case | step kỳ vọng |
| --- | --- |
| lockAttempt | `login.lock_attempt` |
| findUser | `login.find_user` |
| saveAttempt | `login.save_attempt` |
| saveLoginState | `login.save_user` |
| insertRefresh | `login.insert_refresh` |
| transaction | `login.transaction` |
| verify | `login.verify_password` |

## Blocker triển khai và giới hạn bằng chứng

Đã chứng minh CRUD membership, cascade Board → membership, FK/CHECK/PK,
rollback và cạnh tranh thu hồi quyền/ghi membership trên PostgreSQL disposable
với schema Board 008 hiện tại. DDL test sinh từ metadata schema, **không chứng
minh migration/deployment**. Không đọc bí mật, không kết nối Supabase, không
dùng DATABASE_URL hiện có, không chạy db:push hoặc Git ghi. Tám scenario PO
vẫn dùng storage fixture; phần List/Card của chúng chưa phải CRUD DB thật.

Schema Board 008 có `workspace_id` bắt buộc và `board_members.user_id` FK
tới User; SQL 009 cũ tại `db/migrations/001_create_board_membership.sql` lại
định nghĩa Board với `created_by`, thiếu `workspace_id` và một số cột/default.
Không chạy SQL cũ để triển khai. Chưa thấy migration Board 008 trong journal
Drizzle hiện tại; catalog đã kiểm tra chỉ thuộc cluster disposable mới,
không phải catalog của DB đang triển khai.

`apps/api/drizzle/reconcile/board-children.sql` là artifact để review cho
List/Card và cột description, có prerequisite schema Board 008 đã reconcile.
File chưa đăng ký journal, chưa chạy và không thay thế việc kiểm tra catalog/
constraints của bảng có sẵn (`IF NOT EXISTS` không sửa schema sai).
Triển khai thật còn cần đối chiếu catalog/lịch sử, lập migration phù hợp;
List/Card cần nền schema/migration 010/011 được duyệt rồi mới kiểm chứng
PostgreSQL/khóa đồng thời cho các thao tác đó và mở route production.
Không coi test fixture pass là nghiệm thu production toàn bộ PBI-009.
