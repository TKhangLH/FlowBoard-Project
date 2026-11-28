# Hợp đồng API FlowBoard v1

Trạng thái: hợp đồng HTTP chuẩn, khớp với triển khai tại ngày 2026-11-04.
Tài liệu mô tả các route và định dạng truyền nhận dữ liệu được đăng ký bởi
`apps/api/index.ts`; điều này không có nghĩa migration cơ sở dữ liệu chưa áp
dụng đã được triển khai. Các tài liệu bàn giao PBI cũ chỉ ghi lại từng giai
đoạn, không phải hợp đồng API thay thế.

## Quy ước hợp đồng

- URL gốc được cấu hình theo từng môi trường. Hiện chưa sử dụng tiền tố `/v1`.
- Các route được bảo vệ nhận `Authorization: Bearer <access-token>`. API lấy
  danh tính người dùng từ `sub` của token đã xác minh; phần thân yêu cầu không thể
  xác lập danh tính người dùng.
- Phần thân JSON sử dụng `Content-Type: application/json`. ID có định dạng UUID.
- Route Auth yêu cầu `Origin` khớp chính xác với danh sách cho phép của API và trả về
  `Cache-Control: no-store`. Route List, Card và Label cũng trả về
  `Cache-Control: no-store`. CORS cho phép gửi thông tin xác thực và các origin được cấu
  hình tường minh.
- Mọi phản hồi thành công của API và `/health` có dạng
  `{ "data": ..., "message"?: string }`. Thao tác không có dữ liệu trả về dùng
  `data: null`; không dùng `204` không có phần thân.
- Mọi phản hồi lỗi có dạng
  `{ "error": { "code": string, "message": string, "details"?: ... } }`.
  Mã lỗi nghiệp vụ được giữ ổn định; lỗi validation có thể đưa thông tin chi
  tiết vào `error.details`. Không gửi nội dung exception, SQL hay thông tin nhạy
  cảm trong response.
- Middleware tại biên ứng dụng chuẩn hóa cả Auth, Workspace, Board, List, Card,
  Label và lỗi route không tồn tại. CORS preflight `OPTIONS` vẫn dùng response
  rỗng theo giao thức CORS, không phải response nghiệp vụ API.

## Kiểm tra tình trạng dịch vụ

| Phương thức và đường dẫn | Xác thực | Phản hồi thành công |
|---|---|---|
| `GET /health` | Không | `200 { "data": { "status": "FlowBoard API is running" } }` (kiểm tra kết nối DB bằng truy vấn `SELECT 1` có timeout; trả `503 DATABASE_UNAVAILABLE` khi DB lỗi và không lộ thông tin nhạy cảm) |

## Xác thực

Tất cả route Auth dùng `/api/auth`, yêu cầu `Origin` nằm trong danh sách cho phép và
trả `Cache-Control: no-store`. Refresh token được lưu trong cookie HttpOnly;
không gửi token này trong JSON hoặc để lộ cho mã giao diện.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `POST /api/auth/login` | JSON `{ "email": string, "password": string }` | `200 { "data": { "user": { "id", "email", "name", "isEmailVerified" }, "accessToken": string } }`; đồng thời đặt refresh cookie |
| `POST /api/auth/refresh` | Refresh cookie; không gửi token JSON | `200 { "data": { "accessToken": string } }`; xoay vòng refresh cookie |
| `POST /api/auth/logout` | Cookie refresh; không có phần thân | `200 { "data": null, "message": string }`; xóa cookie refresh |

Đăng nhập từ chối các trường trong phần thân không được khai báo. Lỗi trả
envelope chuẩn; đăng nhập bị khóa trả `429` kèm `Retry-After`. Refresh bị từ chối
trả `401` và xóa cookie. Đăng ký, đăng nhập Google, đặt lại mật khẩu
và xác minh email hiện chưa được triển khai thành API route.

## Workspace và thành viên Workspace

Các vai trò Workspace là `OWNER`, `ADMIN` và `MEMBER`.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `GET /api/workspaces` | Không có phần thân | `200 { "data": WorkspaceWithMembership[], "message"?: string }` |
| `POST /api/workspaces` | `{ "name": string, "slug": string, "description"?: string }` | `201 { "data": Workspace, "message"?: string }` |
| `GET /api/workspaces/:id` | Không có phần thân | `200 { "data": WorkspaceWithRole, "message"?: string }` |
| `PATCH /api/workspaces/:id` | `name`, `description` tùy chọn | `200 { "data": Workspace, "message"?: string }` |
| `DELETE /api/workspaces/:id` | Không có phần thân | `200 { "data": null, "message": string }` |
| `GET /api/workspaces/:id/members` | Không có phần thân | `200 { "data": WorkspaceMember[], "message"?: string }` |
| `POST /api/workspaces/:id/members` | `{ "userId": UUID, "role"?: WorkspaceRole }` | `201 { "data": null, "message": string }` |
| `PATCH /api/workspaces/:id/members/:userId` | `{ "role": WorkspaceRole }` | `200 { "data": null, "message": string }` |
| `DELETE /api/workspaces/:id/members/:userId` | Không có phần thân | `200 { "data": null, "message": string }` |

`Workspace` gồm `id`, `name`, `slug`, `description`, `ownerId`, `createdAt` và
`updatedAt`. Phản hồi danh sách cũng có `role` và `memberCount`;
`WorkspaceWithRole` có `role`. Người tạo Workspace được gán vai trò `OWNER`.
Chỉ OWNER/ADMIN được cập nhật; chỉ OWNER được xóa. Quyền quản lý thành viên
được kiểm tra tại route/service.

## Board và thành viên Board

Các vai trò Board là `Admin`, `Member` và `Observer`.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `POST /api/workspaces/:workspaceId/boards` | `{ "name": string, "description"?: string }` | `201 { "data": BoardWithRole, "message"?: string }` |
| `GET /api/workspaces/:workspaceId/boards` | Không có phần thân | `200 { "data": BoardWithRole[], "message"?: string }` |
| `GET /api/boards/:boardId` | Không có phần thân | `200 { "data": { "id": UUID, "name": string } }` |
| `DELETE /api/boards/:boardId` | Không có phần thân | `200 { "data": { "id": UUID } }` |
| `POST /api/boards/:boardId/members` | `{ "userId": UUID, "role"?: BoardRole }` | `201 { "data": BoardMember }` |
| `PATCH /api/boards/:boardId/members/:userId` | `{ "role": BoardRole }` | `200 { "data": BoardMember }` |
| `DELETE /api/boards/:boardId/members/:userId` | Không có phần thân | `200 { "data": BoardMember }` |

Tạo Board yêu cầu người dùng là thành viên Workspace và gán người tạo vai trò
`Admin`. Route đọc Board chỉ trả metadata Board, **không** trả Lists hoặc Cards.
Hợp đồng hiện không có điểm cuối API trong môi trường production để đọc danh sách List/Card.

## List

Tiêu đề List được trim, là bắt buộc và tối đa 255 đơn vị mã trong chuỗi
JavaScript. Service hiện giới hạn tối đa 50 List trên mỗi Board, gán vị trí số
nguyên bắt đầu từ 0 và so sánh tiêu đề đã trim có phân biệt hoa/thường trong
cùng Board. Đây là quy tắc/giới hạn của triển khai hiện tại; thay đổi chúng là
một thay đổi hợp đồng.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `POST /api/boards/:boardId/lists` | `{ "title": string }` | `201 { "data": ListDto }` |
| `PATCH /api/boards/:boardId/lists/:listId` | `{ "title": string }` | `200 { "data": ListDto }` |
| `PATCH /api/lists/:id` | `{ "title": string }` (chấp nhận alias `name` kiểu cũ) | `200 { "data": ListDto }` |
| `DELETE /api/boards/:boardId/lists/:listId` | Bỏ qua phần thân hoặc gửi `{ "confirmDeleteCards"?: boolean }` | `200 { "data": null }` |

`ListDto` có dạng `{ id, boardId, title, position, createdAt, updatedAt }`;
timestamp là chuỗi ISO-8601. Phần thân JSON phải đúng cấu trúc; trường không xác
định và tham số truy vấn sẽ bị từ chối. Alias sửa tiêu đề trực tiếp được giữ để
tương thích; ứng dụng khách nên gửi `title`.

Xóa List rỗng sẽ thành công. Nếu List còn Card và không có xác nhận, API trả
`409 LIST_NOT_EMPTY`, có thể kèm `{ "details": { "cardCount": integer } }`.
Hiện tại, nếu xác nhận xóa, API trả `501 LIST_CARD_DELETION_NOT_IMPLEMENTED`;
không có Card nào bị xóa.

Lỗi List dùng envelope chuẩn; mã nghiệp vụ và `details` (nếu có) nằm trong
`error`.

| Mã trạng thái HTTP | Mã lỗi |
|---|---|
| `400` | `VALIDATION_ERROR`, `INVALID_REQUEST` |
| `401` | `UNAUTHENTICATED` |
| `403` | `FORBIDDEN` |
| `404` | `BOARD_NOT_FOUND`, `LIST_NOT_FOUND` |
| `409` | `LIST_TITLE_EXISTS`, `LIST_LIMIT_REACHED`, `LIST_NOT_EMPTY`, `LIST_POSITION_EXHAUSTED` |
| `501` | `LIST_CARD_DELETION_NOT_IMPLEMENTED` |
| `503` | `SERVICE_UNAVAILABLE` |

## Card

Tiêu đề Card được trim, là bắt buộc và tối đa 255 đơn vị mã trong chuỗi
JavaScript. Service hiện giới hạn tối đa 500 Card trên mỗi List và cho phép
trùng tiêu đề. Việc sắp xếp dùng bộ cấp khóa phân số Base62 đã triển khai: List
rỗng bắt đầu ở `a0`; khóa là chuỗi và được so sánh theo thứ tự khóa. Client chỉ
cần xem khóa là giá trị không cần diễn giải, ngoại trừ khi gọi thao tác di chuyển.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `POST /api/boards/:boardId/lists/:listId/cards` | `{ "title": string }` | `201 { "data": CardDto }` |
| `PATCH /api/cards/:id` | `{ "title": string }` | `200 { "data": CardDto }` |
| `PATCH /api/cards/:id/move` | `{ "targetListId"?: UUID, "listId"?: UUID, "position"?: string \| null, "prevKey"?: string \| null, "nextKey"?: string \| null }` | `200 { "data": CardDto }` |
| `PATCH /api/cards/:id/due-date` | `{ "dueDate": string \| null }` (chuỗi ISO-8601 ngày giờ UTC hoặc null để xóa hạn chót) | `200 { "data": CardDto }` |

`CardDto` có dạng `{ id, listId, title, position, dueDate, isOverdue?, createdAt, updatedAt }`;
`position` là chuỗi và timestamp là ISO-8601. `dueDate` là chuỗi ISO-8601 (ví dụ `"2026-12-30T17:00:00.000Z"`)
hoặc `null` nếu chưa đặt hạn chót; `isOverdue` là boolean tính toán động (chỉ xuất hiện khi thẻ có `dueDate`:
`true` khi `dueDate < now` và List hiện tại không phải là "Done" hoặc "Hoàn thành", `false` nếu ở cột
"Done"/"Hoàn thành" hoặc `dueDate >= now` hoặc `dueDate` là `null`). Phần thân khi tạo/cập nhật phải đúng cấu
trúc; tham số truy vấn bị từ chối. Di chuyển yêu cầu `targetListId` hoặc alias
`listId` kiểu cũ. Nếu gửi `position`, API dùng trực tiếp khóa hợp lệ đó; nếu
không, `prevKey`/`nextKey` được chuyển cho bộ cấp khóa phân số. List đích phải
thuộc cùng Board với Card hiện tại; di chuyển sang Board khác trả
`400 CROSS_BOARD_MOVE`. Xóa Card không phải route dùng trong production.
Đổi tên thẻ nhanh (`PATCH /api/cards/:id`) phục vụ tính năng Inline Edit (PBI-023).
Phần thân yêu cầu `{ "title": string }` (tối đa 255 ký tự sau khi trim). Các quy tắc
xác thực: nếu `title` để trống (`""`), API trả về `400 VALIDATION_ERROR` kèm thông báo
`"Tiêu đề thẻ không được để trống"`; nếu `title` chỉ gồm khoảng trắng (`"   "`), API trả về
`400 VALIDATION_ERROR` kèm thông báo `"Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng"`;
nếu vượt quá 255 ký tự, trả về `400 VALIDATION_ERROR` kèm thông báo `"Tiêu đề thẻ quá dài, tối đa 255 ký tự"`.
Thao tác này chỉ cho phép thành viên Board có vai trò `Admin` hoặc `Member`; thành viên
vai trò `Observer` bị từ chối với `403 FORBIDDEN` (`"Không đủ quyền thực hiện thao tác."`).
Nếu thẻ không tồn tại, API trả về `404 CARD_NOT_FOUND` (`"Không tìm thấy thẻ."`). Khi thành công,
API trả về `200 { "data": CardDto }` kèm header `Cache-Control: no-store` và tự động ghi nhận nhật ký vào Activity Log.

Cập nhật hạn chót (`PATCH /api/cards/:id/due-date`) chỉ cho phép thành viên Board có vai trò
`Admin` hoặc `Member`; thành viên vai trò `Observer` bị từ chối với `403 FORBIDDEN`.

Lỗi Card dùng envelope chuẩn; mã nghiệp vụ nằm trong `error.code`.

| Mã trạng thái HTTP | Mã lỗi |
|---|---|
| `400` | `VALIDATION_ERROR`, `INVALID_REQUEST`, `CROSS_BOARD_MOVE` |
| `401` | `UNAUTHENTICATED` |
| `403` | `FORBIDDEN` |
| `404` | `BOARD_NOT_FOUND`, `LIST_NOT_FOUND`, `CARD_NOT_FOUND` |
| `409` | `CARD_LIMIT_REACHED` |
| `500` | `INTERNAL_ERROR`, `ORDER_UNAVAILABLE` |
| `503` | `CARD_ORDER_UNAVAILABLE`, `SERVICE_UNAVAILABLE` |

## Label

Tên Label được trim, là bắt buộc và tối đa 50 đơn vị mã. Tên trùng được từ
chối theo cách so sánh không phân biệt hoa/thường trong cùng Board. Hiện API
chấp nhận mọi chuỗi màu sau khi trim nếu không rỗng; bảng màu sáu màu của FE
chỉ là kiểm tra dữ liệu cục bộ, chưa phải enum phía server.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `GET /api/boards/:boardId/labels` | Không có phần thân | `200 { "data": LabelDto[] }` |
| `POST /api/boards/:boardId/labels` | `{ "name": string, "color": string }` | `201 { "data": LabelDto }` |
| `PATCH /api/boards/:boardId/labels/:labelId` | Cần có ít nhất `name` hoặc `color` | `200 { "data": LabelDto }` |
| `DELETE /api/boards/:boardId/labels/:labelId` | Không có phần thân | `200 { "data": null, "message": string }` |
| `GET /api/cards/:cardId/labels` | Không có phần thân | `200 { "data": LabelDto[] }` |
| `POST /api/cards/:cardId/labels` | `{ "labelId": UUID }` | `200 { "data": LabelDto[] }` |
| `DELETE /api/cards/:cardId/labels/:labelId` | Không có phần thân | `200 { "data": null, "message": string }` |

`LabelDto` có dạng `{ id, boardId, name, color, createdAt, updatedAt}`;
timestamp là ISO-8601. Gán Label có tính idempotent. Card và Label phải thuộc
cùng Board. Đọc yêu cầu là thành viên Board; thao tác ghi từ chối vai trò
Observer. Lỗi Label dùng envelope chuẩn với các mã trong `error.code`:
mã `VALIDATION_ERROR`, `UNAUTHENTICATED`, `FORBIDDEN`, `BOARD_NOT_FOUND`,
`CARD_NOT_FOUND`, `LABEL_NOT_FOUND`, `LABEL_NAME_EXISTS` và
`CROSS_BOARD_LABEL_ASSIGNMENT`.
Mã trạng thái HTTP tương ứng lần lượt là `400`, `401`, `403`, `404`, `404`, `404`, `409`
và `400`; lỗi chưa xác định ánh xạ thành `500 INTERNAL_ERROR`.

## Activity Log (Nhật ký hoạt động của thẻ)

Nhật ký hoạt động ghi nhận và hiển thị toàn bộ lịch sử tương tác trên thẻ nhằm
phục vụ việc truy xuất nguồn gốc thay đổi (theo đặc tả `activity_log.feature`).
Nhật ký là dữ liệu kiểm toán bất biến (audit trail), được hệ thống tự động ghi nhận
khi xảy ra các hành động trên thẻ: tạo thẻ (`CARD_CREATED`), đổi tên thẻ (`CARD_RENAMED`),
di chuyển thẻ sang List khác (`CARD_MOVED`), cập nhật mô tả (`CARD_DESCRIPTION_UPDATED`)
và thay đổi hạn chót (`CARD_DUE_DATE_UPDATED`). Client không có API tạo/sửa/xóa trực tiếp.

| Phương thức và đường dẫn | Yêu cầu | Phản hồi thành công |
|---|---|---|
| `GET /api/cards/:cardId/activities` | Không có phần thân; query param `limit` (tùy chọn, 1..100, mặc định 50) | `200 { "data": ActivityLogDto[] }` |

`ActivityLogDto` có dạng:
- `id`: UUID của bản ghi hoạt động.
- `cardId`: UUID của thẻ tương ứng.
- `actorId`: UUID người dùng thực hiện thao tác.
- `actorName`: Tên hiển thị của người thực hiện tại thời điểm thao tác (VD: "Admin User", "Member User").
- `type`: Loại hoạt động, gồm `"CARD_CREATED"`, `"CARD_RENAMED"`, `"CARD_MOVED"`, `"CARD_DESCRIPTION_UPDATED"`, `"CARD_DUE_DATE_UPDATED"`.
- `content`: Chuỗi mô tả hoạt động chuẩn hóa hiển thị trên giao diện (khớp định dạng các kịch bản BDD).
- `metadata` (tùy chọn): Dữ liệu ngữ cảnh chi tiết (`oldTitle`, `newTitle`, `fromListTitle`, `toListTitle`, `oldDueDate`, `newDueDate`,...).
- `createdAt`: Chuỗi timestamp ISO-8601 UTC ghi nhận thời điểm thao tác.

Danh sách phản hồi luôn được sắp xếp theo thời gian mới nhất ở trên cùng (`createdAt DESC`).
Mọi thành viên thuộc Board chứa thẻ (`Admin`, `Member`, `Observer`) đều có quyền đọc nhật ký hoạt động.
Người dùng không thuộc Board bị từ chối với `403 FORBIDDEN`. Thẻ không tồn tại trả về `404 CARD_NOT_FOUND`.

| Mã trạng thái HTTP | Mã lỗi |
|---|---|
| `400` | `VALIDATION_ERROR`, `INVALID_REQUEST` |
| `401` | `UNAUTHENTICATED` |
| `403` | `FORBIDDEN` |
| `404` | `CARD_NOT_FOUND`, `BOARD_NOT_FOUND` |
| `500` | `INTERNAL_ERROR` |

## Tuyến chỉ dùng trong kiểm thử và các API chưa thuộc hợp đồng

`authorization/memberApi.ts` có các thao tác List/Card tùy chọn dành cho
bộ dữ liệu kiểm thử, sử dụng cấu trúc `name`/mô tả kiểu cũ. Chúng chỉ được bật bằng
cờ kiểm thử tường minh `boardListCardFixtures` và không được đăng ký bởi
`apps/api/index.ts`. Đây không phải tuyến API dùng trong production.

Hiện không có điểm cuối API trong môi trường production để đọc danh sách List/Card, xóa Card, đăng
ký tài khoản, đăng nhập Google, đặt lại mật khẩu, xác minh email hoặc đọc Board
đầy đủ kèm Lists/Cards. Các kịch bản BDD mô tả những hành vi này là yêu cầu sản
phẩm, không phải bằng chứng rằng điểm cuối API đã tồn tại.
Cụ thể, `board_list_card.feature` yêu cầu xác nhận xóa một List không rỗng cùng
các Card bên trong, trong khi điểm cuối hiện tại trả `501` và không xóa dữ liệu.
`labels.feature` mô tả chức năng Label hiện chỉ được lưu trong trạng thái cục bộ của
FE; chưa tích hợp lưu lên máy chủ.

## Điều kiện về cơ sở dữ liệu và tích hợp giao diện

`apps/api/src/db/schema.ts` khai báo các bảng `lists`, `cards`, `labels` và
`card_labels`; entrypoint production cũng kết nối các thành phần phụ thuộc cần thiết cho
các route này. Tuy nhiên, `apps/api/drizzle/meta/_journal.json` hiện dừng ở
`0002_workspace_auth_alignment`; chưa có migration cho các bảng con này.
`drizzle/reconcile/board-children.sql` là tệp SQL tham khảo chưa đăng ký và có
cấu trúc Card/List khác. Không coi schema trong source hoặc tệp đó là bằng
chứng schema đã được triển khai trên database; không dùng `db:push` để bỏ qua
quy trình đối chiếu.

Giao diện Label của FE hiện chỉ cập nhật trạng thái Board cục bộ thông qua `labelData.ts`;
không gửi yêu cầu đến Label API hoặc đồng bộ dữ liệu lên máy chủ. Mock Workspace
API được dự kiến giữ cùng cấu trúc phản hồi với backend; các route mock chưa
được hỗ trợ trả `501` dành riêng cho mock.

Trước khi tuyên bố API List/Card/Label sẵn sàng cho môi trường production, cần đối chiếu
baseline database thực tế, rà soát và đăng ký các migration bổ sung khớp với
`apps/api/src/db/schema.ts`, chỉ áp dụng qua quy trình migration đã được duyệt,
đồng thời bổ sung/chạy kiểm thử tích hợp PostgreSQL trên database cô lập. Trong
quá trình chốt hợp đồng này, không kiểm tra hoặc thay đổi database dùng chung
hay production.
