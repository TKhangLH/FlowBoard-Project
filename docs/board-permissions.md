# PBI-009 / Issue #45 — Quyền theo từng Board

## Ghi chú tích hợp main f741017 (30/10/2026)

Schema hiện dùng Board–Workspace của main: `boards.workspace_id` bắt buộc và
tham chiếu `workspaces.id`; `board_members` có khóa chính `(board_id, user_id)`
và FK tới Board/User. Repository tạo Board và membership `Admin` trong cùng
transaction. Role Board là `Admin/Member/Observer`; role Workspace
`OWNER/ADMIN/MEMBER` không thay thế membership Board. Kiểu BoardRole của
repository được lấy từ contract 009.

`docs/features/phan_quyen.feature` giữ nguyên toàn bộ 8 scenario nghiệp vụ của
main. 21 trường hợp fixture của 009 được giữ nguyên tại
`docs/features/phan_quyen_guard.feature`, tránh áp Background nghiệp vụ của main
vào fixture. Runner `tests/authorization/gherkin.test.mts` chạy feature fixture;
hai cấu hình Vitest cùng dùng inventory `tests/**/*.test.{ts,mts}`.
Việc parse được feature main không chứng minh 8 scenario nghiệp vụ đã được
thực thi: chưa có step implementation cho feature đó. Đổi role, bảo vệ Admin
tự xóa/hạ quyền và lỗi 404 cho tài nguyên thiếu vẫn là yêu cầu phải hoàn thành;
không thay chúng bằng hành vi 403 tạm thời của guard. `memberApi.ts` vẫn chỉ
là ví dụ chưa mount, callback chưa thực hiện CRUD.

**Không chạy SQL 009 cũ để triển khai schema này.**
`apps/api/db/migrations/001_create_board_membership.sql` tạo `boards` với
`created_by NOT NULL`, thiếu `workspace_id`, `description` và default UUID;
`board_members.user_id` thiếu FK. `CREATE TABLE IF NOT EXISTS` không sửa bảng
đã tồn tại, nên thứ tự chạy có thể giữ lại schema sai hoặc khiến insert Board
của repository thất bại. File này cũng định nghĩa List/Card tạm thời; reader
009 dùng `lists.board_id` và `cards.list_id`, nhưng schema Drizzle main chưa
có hai bảng này. Migration runner hiện dùng `drizzle`/reconciliation, không
đọc thư mục `db/migrations`; chưa thấy migration Board 008 trong lịch sử
Drizzle đã kiểm tra. Cần đối chiếu catalog và lịch sử triển khai trong công
việc DB riêng trước khi thiết kế migration tiến tới. Không sửa SQL, journal,
snapshot hay chạy migration/db:push trong lần tích hợp này.

Test tích hợp mới dùng Drizzle sinh SQL với client giả để kiểm tra transaction,
membership và reader/guard. Không mở kết nối DB; chưa chứng minh constraints,
rollback, migration hay concurrency trên PostgreSQL thật. Test DB chuyên biệt
không chạy. Các phần bên dưới ghi lại phạm vi/baseline lịch sử của 009, không
phải mô tả trạng thái main hiện tại.

Người phụ trách: Tâm (policy, contracts, service guard, middleware, unit/fixture test). Thuật: schema/migration Board membership, repository DB thật, API thành viên và tích hợp nghiệp vụ. Ngày: 27/10/2026.

Trạng thái: phần lõi của Tâm đã triển khai, chờ review. **Chưa hoàn thành toàn bộ PBI-009.**

## Baseline và phạm vi

Nhánh `feature/PBI-009-phan-quyen-be` tạo từ `origin/main` tại `c973086` sau fetch và khi working tree sạch. Main hiện chỉ có Fastify `/health`, chưa có auth PBI-006 hoặc nền schema/API Board. Không lấy commit hoặc copy code từ PBI-006/PBI-007. `apps/api/index.ts` và endpoint `/health` giữ nguyên. Các route trong test chỉ là fixture, không được đăng ký trong server thật.

Nguồn: ảnh tiêu chí Issue #45 do Tâm cung cấp, AGENTS.md và PDF “Quy trình Agentic Scrum FlowBoard” (12/10/2026). PDF quy định duyệt kế hoạch trước code, kiểm tra quyền tại service, test ma trận, tối đa 5 vòng tự sửa và review trước nghiệm thu. Các ví dụ mã PBI/công cụ/Git trong PDF không thay thế phạm vi Issue #45 hoặc cho phép tự commit/merge.

Không tìm thấy `phan_quyen.feature` trên baseline đã fetch nên tạo mới tại `docs/features/phan_quyen.feature`. Thiết kế DB gộp trên main từng đề xuất role Workspace; policy này **không** suy quyền Board từ Workspace, người tạo hoặc role chung trên user.

## Ma trận quyền

Role chỉ có ý nghĩa với cặp `(userId, boardId)`. Các action được liệt kê tường minh; action mới mặc định bị từ chối cho đến khi được duyệt và bổ sung policy/test.

| Action | Admin | Member | Observer | Căn cứ |
| --- | --- | --- | --- | --- |
| `board.read` | Cho phép | Cho phép | Cho phép | Phạm vi đã chốt |
| `list.read` | Cho phép | Cho phép | Cho phép | Phạm vi đã chốt |
| `card.read` | Cho phép | Cho phép | Cho phép | Phạm vi đã chốt |
| `list.create` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `list.update` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `list.delete` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `card.create` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `card.update` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `card.delete` | Cho phép | Cho phép | Từ chối | Phạm vi đã chốt |
| `board.delete` | Cho phép | Từ chối | Từ chối | Phạm vi đã chốt |
| `board.member.add` | Cho phép | Tạm từ chối | Từ chối | Member chờ lead xác nhận |
| `board.member.remove` | Cho phép | Tạm từ chối | Từ chối | Member chờ lead xác nhận |

Không có membership hoặc role ngoài đúng `Admin`, `Member`, `Observer` thì từ chối. Không tự chuẩn hóa `admin` thành `Admin`. Chưa có action đổi role, chuyển Admin, rời Board hay đổi cài đặt Board. Admin được phép mọi action **trong ma trận này**, không có wildcard cho tính năng tương lai.

Policy cho phép remove member chưa giải quyết nghiệp vụ Admin cuối cùng: chưa có API xóa member thật trong phần này; không được suy ra rằng đã được phép triển khai xóa/hạ quyền Admin cuối cùng.

## Contracts bàn giao Thuật

Nguồn định nghĩa chính thức: `apps/api/src/authorization/contracts.ts`.

```ts
interface BoardRoleReader {
  findRole(input: { userId: string; boardId: string }): Promise<{
    userId: string;
    boardId: string;
    role: string;
  } | null>;
}

interface BoardResourceReader {
  findList(listId: string): Promise<{ id: string; boardId: string } | null>;
  findCard(cardId: string): Promise<{ id: string; listId: string } | null>;
}
```

Thuật cần triển khai:

- `findRole`: đọc membership hợp lệ của đúng cả user và Board; không có membership/Board hợp lệ thì trả null. Không fallback sang Workspace role hoặc `created_by`. Reader phải xử lý Board bị xóa/vô hiệu hóa phù hợp schema; không trả membership mồ côi.
- `findList`: đọc đúng List và Board thực tế của nó. `findCard`: đọc đúng Card và List cha thực tế. Tài nguyên không tồn tại trả null; lỗi DB phải reject, không cấp quyền mặc định.
- Mọi ID được coi là định danh opaque, không ép UUID tại lõi này. Thuật kiểm tra định dạng input của API bằng quy ước/Zod của module nghiệp vụ.
- Runtime guard kiểm tra ID được trả về khớp ID đã hỏi và role nằm trong tập hợp hợp lệ. Đây là kiểm tra hợp đồng, không thay thế việc xây reader từ nguồn DB đáng tin cậy.

Thêm các reader qua dependency injection, có thể đóng trên transaction của service. Không có schema, SQL, migration hoặc implementation DB trong phần của Tâm.

## Service guard và phạm vi tài nguyên

`createBoardAuthorization({ roles, resources })` trả:

```ts
assertAllowed(input: BoardPermissionRequest): Promise<AuthorizedBoard>;
runAuthorized<T>(input: BoardPermissionRequest,
  operation: (context: AuthorizedBoard) => Promise<T>): Promise<T>;
```

`actor` là principal backend đã xác thực, chỉ chứa `userId`; không deserialize actor từ body/header. Các caller không qua HTTP cũng phải cung cấp principal từ cơ chế xác thực đáng tin cậy. Guard chỉ kiểm tra principal được cung cấp, không tự verify JWT hoặc viết lại authentication.

| Action | Target bắt buộc | Cách xác định Board |
| --- | --- | --- |
| `board.*`, `list.create` | `{ kind: 'board', boardId }` | Board ID là selector, phải lookup membership của chính Board đó |
| `list.read/update/delete`, `card.create` | `{ kind: 'list', listId, expectedBoardId? }` | Đọc List thật → Board; tạo Card phải kiểm tra List cha |
| `card.read/update/delete` | `{ kind: 'card', cardId, expectedBoardId? }` | Đọc Card thật → List thật → Board |

`board.*` trong bảng chỉ là cách viết gọn cho bốn action Board có trong ma trận, không phải wildcard trong code. Target sai kind bị từ chối. `expectedBoardId` là Board trên route dùng để kiểm tra khớp, không phải nguồn cấp quyền. Không có Board trên route thì vẫn resolve Board thật từ tài nguyên và lookup membership của Board đó.

`runAuthorized` chỉ gọi callback sau khi guard thành công. Context trả về được freeze, có userId/boardId/role/action do backend resolve. Không nhận role hoặc Board thực tế từ payload người gọi. Trường hợp từ chối/lỗi reader không gọi callback. Lỗi callback nghiệp vụ được truyền tiếp, không giả thành lỗi phân quyền.

Guard không tự bảo đảm transaction hoặc giữ khóa đến khi callback ghi dữ liệu. Thuật phải phối hợp lookup/kiểm tra/ghi trong transaction với các khóa hoặc điều kiện cập nhật phù hợp, đặc biệt khi đổi membership hoặc chuyển tài nguyên đồng thời. Unit/fixture test chưa chứng minh phần này.

## Middleware và tích hợp auth

`createBoardPermissionMiddleware` nhận `authorization`, action cố định tại khai báo route, `actorFromRequest` và `targetFromRequest`.

Sau khi PBI-006 có trong baseline tích hợp, dùng `app.authenticate` trước middleware; `actorFromRequest` lấy `request.userId` do auth thiết lập, không lấy userId/role từ body/header. `targetFromRequest` lấy ID trên route, rồi service guard tự kiểm tra Board thực tế. Không dùng JWT role tự khai để thay lookup membership.

```text
authentication hiện có
  → middleware dùng assertAllowed
  → service dùng assertAllowed/runAuthorized lần nữa
  → ghi dữ liệu trong transaction nghiệp vụ phù hợp
```

Middleware không gắn hoặc cache một cờ “đã cấp quyền” để service bỏ kiểm tra. Test có trường hợp middleware thấy Member nhưng service thấy Observer: thao tác ghi không được gọi. Thuật cần gắn kiểm tra tại từng hành động của API nghiệp vụ, không chỉ middleware hoặc UI.

Main hiện chưa có `app.authenticate`/`request.userId`; vì vậy không có adapter auth thật hoặc route nghiệp vụ thật được gắn trong PR phần lõi này.

## Quy ước lỗi

`BoardAuthorizationError` có `statusCode` và message cố định, không chứa lỗi reader thô.

| Trường hợp | Hành vi hiện tại | Trạng thái quyết định |
| --- | --- | --- |
| Không có actor/userId hợp lệ | 401 `Unauthorized` | Đã chốt |
| Thiếu membership, role/action không hợp lệ, không đủ quyền | 403 `Forbidden` | Đã chốt |
| List/Card/List cha không tồn tại, target không hợp lệ, sai Board hoặc reader trả sai ID | 403 `Forbidden` | **Đề xuất tạm, chờ lead xác nhận** để tránh tiết lộ tài nguyên; chưa coi là hợp đồng API chính thức |
| Reader reject/throw | 503 `Authorization unavailable`, không gọi writer | **Đề xuất kỹ thuật, chờ lead review**; không lộ lỗi DB và không chuyển thành allow |

Fastify mặc định trong route fixture sử dụng `statusCode`; khi tích hợp với error handler của auth/CRUD, Thuật phải giữ đúng status và map response theo hợp đồng lỗi đã được lead duyệt. Không thay đổi error handler hoặc endpoint thật ở bước này.

## Kịch bản và cách chạy

`docs/features/phan_quyen.feature` có 9 khối Scenario/Scenario Outline, biên dịch thành 21 trường hợp cụ thể. Tất cả gắn tag `@fixture`:

| Nhóm | Số trường hợp | Cách thực thi |
| --- | --- | --- |
| Admin thêm/xóa member | 2 | Gọi service guard với callback giả |
| Member tạo/sửa/xóa List/Card | 6 | Gọi service guard trực tiếp |
| Member xóa Board | 1 | Gọi service trực tiếp, assert writer không chạy |
| Observer gọi API ghi | 3 | Fastify route fixture, auth fixture, reader giả |
| Observer đọc | 3 | Gọi service guard trực tiếp |
| Thiếu membership | 1 | Service + reader giả |
| Sai Board cho List/Card/List cha | 3 | Fastify route fixture |
| Role không hợp lệ | 1 | Service + reader giả |
| Thiếu actor | 1 | Service fixture, trả 401 |

`tests/authorization/gherkin.test.mts` đọc đúng file feature, parse và compile bằng Cucumber Gherkin, rồi chạy từng step của từng trường hợp qua các hàm thật của module phân quyền. Step không có mapping gây fail; không dùng tên scenario để trả sẵn kết quả; không bỏ qua tag pending/skip. Có thêm một test kiểm tra inventory/tag, nên file này báo 22 test gồm 21 trường hợp Gherkin và 1 kiểm tra cấu trúc.

Chạy tại root repo (PowerShell có thể dùng `pnpm.cmd`):

```text
pnpm --filter @flowboard/api test
pnpm --filter @flowboard/api test:gherkin
pnpm --filter @flowboard/api typecheck
pnpm --filter @flowboard/api lint
pnpm --filter @flowboard/api build
git diff --check
```

Vitest đặt `envDir: false`, không nạp file `.env`. Không cần DB, tài khoản, JWT secret hoặc thông tin thật. Chỉ thêm dev dependencies Vitest, oxlint, Cucumber Gherkin và Cucumber Messages; không thêm dependency auth/DB.

Kết quả chạy ngày 27/10/2026: **110/110 test pass** (76 service/policy, 12 middleware fixture, 22 Gherkin/inventory); typecheck, lint và build API pass ở vòng kiểm tra đầu tiên. Giới hạn tối đa 5 vòng tự sửa; nếu test sai phải giải thích và chờ người duyệt, không sửa để xanh giả.

76 test service gồm 36 ô role × action và các ca principal thiếu, membership/role/action không hợp lệ, ID trả sai, lỗi reader, target sai kind, sai Board, tài nguyên thiếu và lỗi callback. Adapter test kiểm tra giả mạo role/userId/boardId từ body/header, actor thiếu, gọi service lại sau middleware và callback không chạy khi từ chối.

**Giới hạn bằng chứng:** mọi reader là spy/fixture; auth là fixture server-side, không verify token; callback không ghi DB; các URL trong test không phải hợp đồng endpoint sản phẩm. Kết quả này chưa chứng minh schema/migration, repository DB, auth thật, API thành viên hoặc CRUD thật. Không có kiểm thử PostgreSQL, migration, QA/Staging hoặc nghiệm thu PBI-009 trong phần này.

## Quyết định còn chờ lead và bàn giao

- Xác nhận hoặc thay đổi tạm deny Member thêm/xóa member.
- Chốt quyền đổi role, chuyển Admin, rời Board và bảo vệ Admin cuối cùng trước khi bổ sung các chức năng này; hiện chưa có action/endpoint tương ứng.
- Chốt 403 hay 404 cho tài nguyên không tồn tại/sai Board, response lỗi chuẩn và 503 cho lỗi reader.
- Thuật triển khai reader và transaction, rồi gắn service guard vào từng API nghiệp vụ; bổ sung kiểm thử DB/API thật và token auth hiện có sau khi phụ thuộc vào main.
- Không coi fixture pass là toàn bộ Issue #45 hoàn thành. Còn cần review, tích hợp, kiểm thử thật và quy trình nghiệm thu của nhóm.
