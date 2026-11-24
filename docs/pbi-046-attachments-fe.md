# PBI-046 — Giao diện đính kèm file và ảnh bìa thẻ

Đã triển khai trên nhánh `feature/PBI-046-dinh-kem-file-anh-bia-FE`. Phạm vi không
bao gồm backend, migration hay dịch vụ lưu trữ. Chưa commit hoặc push.

## Trạng thái và yêu cầu sản phẩm đã chốt

Qua kiểm tra mã nguồn, chưa tìm thấy các route backend hoặc hợp đồng API đã được
thống nhất cho chức năng đính kèm/ảnh bìa PBI-046. Toàn bộ nội dung bên dưới là
**hợp đồng API đề xuất**, chưa chứng minh việc tích hợp backend hoạt động. Ở chế độ
production, các lỗi HTTP, mạng hoặc cấu trúc dữ liệu được hiển thị; hệ thống không
tự chuyển sang ghi dữ liệu cục bộ rồi báo thành công.

Áp dụng yêu cầu trong issue đã được người dùng chọn: ảnh bìa hiển thị trên cả
**Kanban và List**. [BDD](features/card_attachments.feature) hiện tại ghi ảnh bìa
không hiển thị trên List. Nội dung BDD được giữ nguyên; PO cần điều chỉnh riêng để
thống nhất yêu cầu. Hiển thị ảnh bìa trên Table/Calendar nằm ngoài phạm vi.

## Hành vi của giao diện

- Hộp thoại chi tiết thẻ có khu vực đính kèm có thể mở rộng. Nút “Đính kèm” /
  “Ảnh bìa” ở thanh bên sẽ mở và đưa focus vào khu vực này; nếu chỉ mở hộp thoại để
  sửa tiêu đề thì không gửi yêu cầu tải danh sách đính kèm.
- Mỗi lần chọn hoặc kéo thả một file. Phía trình duyệt kiểm tra file không rỗng,
  MIME thuộc danh sách cho phép và dung lượng tối đa **10 × 1024 × 1024 byte**
  (chấp nhận file có dung lượng đúng bằng giới hạn).
- Admin/Member dùng hàm `canBoard(normalizeBoardRole(...), 'card:update')` hiện có.
  Observer được xem/tải xuống. Khi quyền thay đổi trong phiên, các thao tác thay
  đổi dữ liệu đang chờ sẽ bị hủy; lỗi 401 dùng cơ chế làm mới phiên/đăng xuất hiện
  có, lỗi 403 thông báo quyền truy cập đã thay đổi.
- Trạng thái Zustand và khóa thao tác đang chờ được quản lý riêng theo thẻ. Cơ chế
  hủy yêu cầu kết hợp kiểm tra định danh yêu cầu/phiên ngăn phản hồi đến muộn cập
  nhật thẻ đã đóng hoặc thẻ đã được chuyển sang xem thẻ khác.
- Upload lên dịch vụ lưu trữ dùng tiến trình XHR; 100% nghĩa là đã truyền hết dữ
  liệu, sau đó có trạng thái riêng “chờ máy chủ xác nhận”. Chỉ dữ liệu được xác nhận
  mới được đưa vào danh sách đính kèm chính thức. Các lời gọi API dùng cơ chế xác
  thực/làm mới phiên hiện có; yêu cầu PUT tới dịch vụ lưu trữ không nhận token hoặc
  cookie của ứng dụng.
- Có thông tin file, xem trước ảnh, URL tải xuống mới, xác nhận xóa, trạng thái đang
  xử lý/lỗi và thử lại. Gỡ ảnh bìa vẫn giữ file; xóa file đang làm ảnh bìa sẽ áp dụng
  đồng thời dữ liệu đính kèm và ảnh bìa do máy chủ trả về.
- Schema danh sách thẻ và phần ánh xạ dữ liệu Board đang hoạt động giữ thông tin
  ảnh bìa. Thao tác di chuyển đã giữ nguyên đối tượng Card. Kanban/List dùng chung
  component ảnh bìa.
- Khi ảnh hết hạn hoặc lỗi, hệ thống làm mới có giới hạn: ảnh bìa được làm mới qua
  danh sách thẻ của Board, gộp yêu cầu trùng và giới hạn trong 30 giây cho mỗi Board;
  ảnh thu nhỏ được làm mới qua danh sách đính kèm đang mở. Ảnh lỗi có nội dung thay
  thế hỗ trợ khả năng tiếp cận. Phản hồi làm mới Board đến muộn không được ghi đè
  thay đổi ảnh bìa mới hơn.
- Không tạo object URL. Các phần tử ảnh tắt thao tác kéo ảnh mặc định của trình duyệt.
- Dữ liệu ảnh bìa và URL tạm thời không được đưa vào bộ nhớ đệm localStorage của
  Board. Hộp thoại thẻ trên thiết bị di động cuộn trong một khung chung, tránh thanh
  bên chồng lên vùng chọn file khi mở rộng khu vực đính kèm.
- Hoạt động được đọc từ BE, không tự tạo từ thao tác phía trình duyệt trong chế độ
  production. Upload/xóa file/thay đổi ảnh bìa thành công sẽ làm mới Nhật ký hoạt
  động đang hiển thị.

## Hợp đồng truyền tải đề xuất — Cần thống nhất với BE

**Điểm chưa thống nhất về cách upload:** issue yêu cầu upload multipart
(`multipart/form-data`), trong khi FE hiện đề xuất đăng ký lượt upload bằng JSON →
`PUT` dữ liệu file trực tiếp tới URL lưu trữ có chữ ký → xác nhận hoàn tất. Luồng
này **chưa phải hợp đồng được duyệt** và chưa đáp ứng yêu cầu multipart trong issue.
BE/PO cần thống nhất dùng multipart (cần sửa adapter) hay duyệt luồng dùng URL có
chữ ký. Kết quả kiểm thử bằng dữ liệu giả không chứng minh việc tích hợp backend
đã hoàn tất.

Tất cả route API bên dưới yêu cầu phiên đăng nhập thông thường và quyền thành viên
Board. ID ở production là ID do máy chủ cấp. Phản hồi API có dạng `{ data: ... }`;
lỗi dùng mã trạng thái 401/403/404/413/415/5xx thông thường. BE phải tự kiểm tra dung
lượng/MIME dựa trên nội dung file, quyền sở hữu file đính kèm, vai trò và loại ảnh
được phép dùng làm ảnh bìa.

### Cấu trúc dữ liệu

```ts
type SignedImage = { url: string; expiresAt: string | null }
type Cover = SignedImage & { attachmentId: string }
type Attachment = {
  id: string; cardId: string; name: string; size: number; mimeType: string
  uploadedBy: { id: string; name: string }; createdAt: string
  thumbnail: SignedImage | null
}
type Snapshot = { cardId: string; attachments: Attachment[]; cover: Cover | null }
```

Các mốc thời gian dùng ISO 8601 có múi giờ. URL ở production dùng HTTP(S);
`expiresAt` là thời điểm hết hạn thực tế, không phải khoảng thời gian hiệu lực.
`null` chỉ dùng cho URL thực sự không hết hạn. Dữ liệu trả về phải có ID đính kèm
không trùng nhau và thuộc đúng thẻ được yêu cầu; ảnh bìa phải tham chiếu tới một
ảnh đính kèm hợp lệ. Không trả khóa lưu trữ dưới dạng URL cho trình duyệt. URL ảnh
thu nhỏ/ảnh bìa phải được cấp lại khi GET và có thời hạn đủ để xem thông thường;
thời hạn URL có chữ ký đề xuất là **15 phút**, còn chờ BE thống nhất. URL tải xuống
được tạo khi có yêu cầu và phải có `Content-Disposition: attachment` cùng tên file
an toàn để trình duyệt tải được file từ nguồn khác.

Danh sách MIME do FE đề xuất: JPEG, PNG, WebP, GIF; PDF; văn bản thuần; CSV; ZIP;
DOC/DOCX; XLS/XLSX. Từ chối SVG, file thực thi và MIME không xác định/rỗng. Danh sách
chính thức và cách hiểu giới hạn “10MB” vẫn cần PO/BE xác nhận.

| Thao tác | Route đề xuất | Đầu vào / kết quả (`data`) |
| --- | --- | --- |
| Lấy danh sách | `GET /api/cards/:cardId/attachments` | `Snapshot`, với URL có chữ ký được cấp lại |
| Đăng ký lượt upload | `POST /api/cards/:cardId/attachments/uploads` | `{ name, size, mimeType }` → `{ uploadId, uploadUrl, expiresAt }` |
| Gửi dữ liệu file | `PUT <uploadUrl>` | Dữ liệu file trực tiếp, đúng `Content-Type`; chỉ trả 2xx sau khi dịch vụ lưu trữ nhận dữ liệu |
| Xác nhận hoàn tất | `POST /api/cards/:cardId/attachments/uploads/:uploadId/complete` | `Snapshot` sau khi BE kiểm tra file đã lưu |
| Tải xuống | `GET /api/cards/:cardId/attachments/:id/download` | `{ url, expiresAt }` |
| Xóa | `DELETE /api/cards/:cardId/attachments/:id` | `Snapshot`; đồng thời gỡ ảnh bìa nếu đang tham chiếu tới file bị xóa |
| Đặt ảnh bìa | `PUT /api/cards/:cardId/cover` | `{ attachmentId }` → `Snapshot` |
| Gỡ ảnh bìa | `DELETE /api/cards/:cardId/cover` | `Snapshot`; không xóa file đính kèm |

Yêu cầu đăng ký upload gửi `Idempotency-Key`, dùng lại khi thử lại cùng đối tượng
File trong cùng thẻ/phiên. BE phải giới hạn khóa theo người thực hiện/thẻ, trả lại
hoặc gia hạn cùng lượt đăng ký khi thử lại, bảo đảm xác nhận hoàn tất nhiều lần
với cùng `uploadId` không tạo thêm kết quả, và dọn các lượt upload bị bỏ dở. Gọi
xác nhận hoàn tất nhiều lần không được tạo file đính kèm/nhật ký trùng. CORS của
dịch vụ lưu trữ phải hỗ trợ PUT và Content-Type, không yêu cầu cookie của ứng dụng.
FE không triển khai dịch vụ lưu trữ hoặc dịch vụ dọn file.

**Bắt buộc tích hợp với danh sách thẻ của Board:** API phân trang hiện có
`GET /api/boards/:id/cards` (bao gồm `groupBy=list`) phải trả
`cover: Cover | null` cho mỗi Card, với URL được cấp lại. Chấp nhận thiếu trường
cover để tương thích với BE hiện tại và ánh xạ thành null; điều này không chứng
minh BE hỗ trợ PBI-046. Không gửi GET đính kèm riêng cho từng thẻ đang hiển thị.
Cần xác nhận phần mở rộng này với BE trước khi bật tính năng ở production.

Các loại sự kiện hoạt động đề xuất mà bộ phân tích FE chấp nhận:
`CARD_ATTACHMENT_ADDED`, `CARD_ATTACHMENT_DELETED`, `CARD_COVER_UPDATED`,
`CARD_COVER_REMOVED`. Các trường hoạt động hiện có được giữ nguyên. BE chịu trách
nhiệm về người thực hiện, nội dung, metadata, thời gian và việc ghi nhật ký đồng
thời với thay đổi dữ liệu. Tên sự kiện/metadata **chưa được thống nhất với BE** và
có thể cần sửa adapter.

## Chế độ dữ liệu giả và giới hạn

Chế độ phát triển `?data=mock` hiện có dùng bộ dữ liệu đính kèm giả riêng, lưu theo
tài khoản/thẻ trong IndexedDB (`flowboard-pbi046-fixture`); không dùng chế độ này
để thay thế khi production gặp lỗi. File là dữ liệu giả dưới dạng data URL cục bộ
trong trình duyệt. Khi mở Board, ảnh bìa được khôi phục bằng một lần đọc tập dữ
liệu giả cục bộ, nên việc tải lại trang không phụ thuộc vào khả năng chứa dữ liệu
ảnh của localStorage. Lỗi lưu trữ cục bộ/hết dung lượng được hiển thị, không được
coi là upload thành công. Tiến trình trong bộ dữ liệu giả không có phần trăm xác
định, không được xem là phép đo upload qua mạng. Bộ dữ liệu giả không tạo lịch sử
hoạt động từ thao tác thay đổi dữ liệu; việc làm mới nhật ký được kiểm thử riêng
bằng các sự kiện máy chủ giả lập.

Các test Node/jsdom không có IndexedDB dùng bộ dữ liệu giả độc lập trong bộ nhớ;
không chứng minh dữ liệu IndexedDB được giữ qua các phiên trình duyệt thực tế.
Lượt kiểm tra nhanh trên trình duyệt ở giai đoạn triển khai ban đầu đã xác nhận
việc khôi phục từ IndexedDB khi tải lại trang sau khi chủ động xóa dữ liệu ảnh bìa
khỏi bộ nhớ đệm Board; kiểm tra này không được chạy lại trong lượt kiểm chứng sau
phê duyệt bên dưới. Cần kiểm chứng tích hợp về lưu trữ qua URL có chữ ký, CORS,
kiểm tra dữ liệu và tính nguyên tử ở BE, header tải xuống thực tế và việc lưu Nhật
ký hoạt động xuyên suốt hệ thống sau khi BE triển khai hợp đồng đã thống nhất.
Trong công việc này không đọc thông tin xác thực, file hoặc dữ liệu người dùng thật.

## Kiểm chứng sau khi được duyệt sửa assertion — 2026-11-24

Các kết quả sau đến từ lượt kiểm chứng sau khi người dùng duyệt sửa assertion.
Trong lượt này chỉ sửa kịch bản test được duyệt và báo cáo; không sửa mã production,
kỳ vọng của test khác, timeout, backend hoặc BDD. Chưa commit hoặc push.

Đã thử từng lệnh gốc `pnpm test`, `pnpm typecheck` và `pnpm lint` qua `pnpm.cmd`.
Tất cả dừng ở trình khởi chạy đã cài với lỗi `Access is denied (os error 5)` trước
khi script được thực thi. Phương án thay thế dùng các executable Vitest, TypeScript
và Oxlint đã cài cục bộ; không cài lại dependency hoặc đổi cấu hình máy.

| Kiểm tra | Kết quả |
| --- | --- |
| Vitest attachments/cover, 4 worker | **26 qua / 0 lỗi / 0 bỏ qua**, bao gồm cả bốn file test của module |
| Toàn bộ Vitest frontend, 4 worker | **866 qua / 2 lỗi / 0 bỏ qua / tổng 868**; kịch bản Comments 1 không tìm thấy hộp thoại, kịch bản Checklist 1 không tìm thấy nút Checklist |
| Toàn bộ Vitest frontend, 1 worker | **868 qua / 0 lỗi / 0 bỏ qua**, trên toàn bộ 74 file test FE; mã thoát 0 |
| TypeScript web (`tsc -b apps/web --noEmit`) | Qua, mã thoát 0 |
| TypeScript API (`tsc -p apps/api/tsconfig.json --noEmit`) | Qua, mã thoát 0; chỉ kiểm tra tĩnh, không sửa API |
| Oxlint web qua executable đã cài ở thư mục gốc | Qua, mã thoát 0; còn 7 cảnh báo có sẵn ngoài phạm vi thay đổi được duyệt |
| Oxlint API qua executable đã cài ở thư mục gốc | Qua, mã thoát 0; còn 4 cảnh báo import/tham số không dùng có sẵn; chỉ kiểm tra tĩnh |
| `git diff --check` | Qua |
| Trình duyệt/Playwright và tích hợp API/dịch vụ lưu trữ thật | Không chạy trong lượt kiểm chứng này; kiểm tra nhanh với dữ liệu giả trên trình duyệt trước đó chỉ là bằng chứng của lượt cũ |

Hai lỗi ở lượt chạy 4 worker trùng tên và biểu hiện với lỗi nền đã được tái hiện
trên `HEAD` chưa sửa trong giai đoạn triển khai. Lượt kiểm tra nền trước đó có
840 qua / 2 lỗi / tổng 842; sau đó cả hai bộ test đều qua khi chạy với một worker.
Không chạy lại `HEAD` trong lượt kiểm chứng này và không tính kết quả cũ là kết
quả qua hiện tại. Không có test đính kèm/ảnh bìa mới nào lỗi trong lượt chạy module
hoặc toàn bộ FE với 4 worker hiện tại. Trong lượt chạy lại toàn bộ FE với một
worker, cả hai kịch bản lỗi nền và tất cả test khác đều qua (868/868). Hai lỗi ở
lượt chạy 4 worker vẫn được ghi nhận bên trên, không bị che đi bởi lượt chạy lại.

Trong [test phản hồi đến muộn](../apps/web/src/features/boards/attachments/attachment.test.tsx),
thay đổi đã được duyệt đổi `toBeUndefined()` thành `toBeNull()` vì phản hồi danh
sách ban đầu đã áp dụng `cover: null`. Test được tăng cường bằng cách sao chép ảnh
bìa của cả hai thẻ sau khi nhận phản hồi danh sách và trước khi giải quyết phản
hồi upload cũ. Phản hồi cũ này cố ý chứa ảnh bìa khác null; test kiểm tra cả hai
thẻ giữ nguyên ảnh bìa đã chụp, transport upload bị hủy, `design.png` không xuất
hiện ở thẻ vừa chọn và `onSaved` không được gọi. Nếu áp dụng ảnh bìa cũ cho bất kỳ
thẻ nào, phép so sánh ảnh bìa đã chụp sẽ thất bại. Kịch bản này đã qua trong lượt
chạy module hiện tại và cả hai lượt chạy toàn bộ FE hiện tại (4 worker và 1 worker).

Các lệnh thay thế (Vitest/Oxlint chạy từ `apps/web`; TypeScript chạy từ thư mục gốc
của repo):

```text
node node_modules/vitest/vitest.mjs run src/features/boards/attachments --maxWorkers=4
node node_modules/vitest/vitest.mjs run --maxWorkers=4
node node_modules/vitest/vitest.mjs run --maxWorkers=1
node apps/web/node_modules/typescript/bin/tsc -b apps/web --noEmit
node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json --noEmit
node ../../node_modules/oxlint/bin/oxlint
```

Lint API chạy từ `apps/api` bằng executable đã cài ở thư mục gốc, với các đầu vào
theo script hiện có: `index.ts src scripts tests *.config.ts`. Báo cáo JSON của
Vitest được ghi vào thư mục đã được Git bỏ qua `apps/web/node_modules/.cache/`;
không bỏ qua test nào hoặc tăng timeout cho test.

Có thêm test hồi quy riêng cho việc làm mới token khi cấp lại URL ảnh bìa; quá
trình làm mới Board dùng bộ theo dõi phiên bản phiên của lớp truyền tải Table API,
nên việc làm mới access token thành công không khiến dữ liệu ảnh bìa vừa cấp lại
bị loại bỏ. Bộ unit test/test tích hợp API ở thư mục gốc không được chạy bằng
phương án thay thế trong lượt kiểm chứng này; trình khởi chạy pnpm đã dừng trước
khi tới bước đó. Các kiểm tra tĩnh API bên trên không có nghĩa là test API đã qua.
Chưa xác nhận tích hợp backend/dịch vụ lưu trữ thật. BE/PO vẫn cần thống nhất
multipart hay upload qua URL có chữ ký, các route đề xuất, chính sách MIME/dung
lượng, URL có chữ ký, metadata ảnh bìa trong danh sách thẻ và tên sự kiện hoạt
động. Yêu cầu ảnh bìa đã chốt vẫn là Kanban **và List**; nội dung BDD mâu thuẫn được
giữ nguyên.

## Các vị trí triển khai chính

- [Module đính kèm](../apps/web/src/features/boards/attachments/): schema, adapter
  thật/giả lập, kiểm tra phiên để chặn phản hồi cũ, trạng thái Zustand, giao diện
  chi tiết thẻ và hiển thị ảnh bìa.
- [Tích hợp chi tiết thẻ](../apps/web/src/features/boards/components/CardDetailsModal.tsx)
  và [thanh bên](../apps/web/src/features/boards/components/CardSidebar.tsx).
- [Schema danh sách thẻ](../apps/web/src/features/boards/table/tableApi.ts),
  [ánh xạ dữ liệu Board](../apps/web/src/features/boards/archive/archiveApi.ts),
  [bộ nhớ đệm Board](../apps/web/src/features/boards/stores/useBoardStore.ts),
  [khôi phục dữ liệu giả](../apps/web/src/features/boards/components/KanbanBoard.tsx).
- [Kanban](../apps/web/src/features/boards/components/KanbanCard.tsx),
  [List](../apps/web/src/features/boards/list/ListCardItem.tsx),
  [bộ phân tích hoạt động](../apps/web/src/features/boards/activity/activityApi.ts),
  [bố cục hộp thoại trên thiết bị di động](../apps/web/src/shared/components/Modal.css).
