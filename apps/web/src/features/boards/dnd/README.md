# PBI-013: Fractional Indexing trên ứng dụng chính

Admin/Member được di chuyển thẻ; Observer và các vai trò không xác định vẫn bị chặn.
FE dùng bản triển khai fractional-indexing v3.2.0 theo giấy phép CC0 được chép vào
mã nguồn dự án (xem `vendor/README.md`). Khi thả, hai thẻ liền kề được xác định sau
khi loại thẻ đang kéo khỏi danh sách; `positionForMove` sinh chuỗi vị trí cho đầu,
giữa, cuối hoặc danh sách rỗng. Chỉ thẻ được kéo nhận khóa mới; không gửi cập nhật
toàn danh sách hay thao tác ghi để cân bằng lại khóa. Khóa dài được giữ nguyên dạng
chuỗi, không bị cắt ngắn hoặc ép sang số.

Ở chế độ API, controller cập nhật lạc quan ngay cả thứ tự và `position`, rồi gửi
một yêu cầu `PATCH /api/cards/:id/move` với `{ targetListId, position }`.
Contract hiện tại yêu cầu `targetListId` kể cả khi di chuyển trong cùng danh sách.
Zod kiểm tra khóa không rỗng, đúng dạng chuẩn và UUID trước khi gửi. Phản hồi
`CardDto` đã được kiểm tra chỉ cập nhật khóa thứ tự, giữ nguyên các chỉnh sửa,
nhãn, hạn chót và các trường cục bộ khác của thẻ. Mỗi bảng chỉ cho phép một lần
di chuyển đang chờ để tránh các yêu cầu ghi chồng nhau. Khi lỗi, FE khôi phục vị
trí và thứ tự cũ nếu vẫn an toàn, giữ các chỉnh sửa đồng thời và hiện thông báo lỗi
dạng toast. Chỉ client xác thực dùng chung được gửi lại yêu cầu sau khi làm mới
token. Lỗi mạng hoặc hủy yêu cầu không chứng minh server đã hoàn tác giao dịch.

Các luồng ánh xạ metadata API, đọc bản chụp dữ liệu qua adapter được truyền vào và
khôi phục cache API đã lưu đều sắp xếp thẻ theo `position`. `comparePositions` ánh
xạ ký tự Base62 sang bộ ký tự thập phân bảo toàn thứ tự trước khi gọi
`localeCompare`: gọi `localeCompare` mặc định trực tiếp trên khóa sẽ đảo sai thứ
tự `aZ` và `aa`. Khóa cũ không nhận diện được giữ nguyên chỗ, không suy ra khóa từ
chỉ số mảng. Thiếu khóa hoặc khóa không hợp lệ ở thẻ liền kề sẽ chặn di chuyển và
báo lỗi. Di chuyển ở chế độ mock vẫn giữ hành vi chưa lưu hiện có; không khẳng
định đã lưu trên server và không sinh hoạt động kiểm toán.

## Giới hạn tích hợp cần Backend xử lý

- Bộ cấp khóa BE hiện chỉ chấp nhận khóa dương bắt đầu bằng chữ thường. Thư viện
  fractional-indexing chuẩn sinh `Zz` trước `a0`. BE từ chối yêu cầu đó; FE hoàn
  tác và hiển thị lỗi. Để hỗ trợ trường hợp biên này, BE cần chấp nhận khóa âm
  chuẩn hoặc cung cấp contract cân bằng lại khóa trong một giao dịch. FE không
  thể tự xử lý trong khi chỉ cập nhật một thẻ và giữ nguyên các khóa hiện có.
- `docs/api-contract.md` chưa có GET dùng trong môi trường thật để đọc danh sách,
  thẻ hoặc toàn bộ bảng. Test F5 xác nhận khôi phục cache FE đã lưu; chưa chứng
  minh tải lại từ cơ sở dữ liệu hay lưu bền vững giữa các thiết bị. Không gọi
  endpoint chưa được tài liệu hóa.
- BE chấp nhận một số khóa không đúng dạng chuẩn như `a00`, nhưng bộ sinh khóa
  chuẩn không thể dùng chúng làm khóa liền kề. Các thẻ này vẫn hiển thị và sắp
  xếp được; di chuyển dùng khóa đó sẽ thất bại an toàn trong khi chờ sửa từ nguồn
  dữ liệu có thẩm quyền. FE không tự viết lại khóa trên toàn bộ client.

## Controller và các tương tác kéo thả hiện có

`createMoveController(port, adapter?)` cho phép truyền các thành phần phụ thuộc
một cách độc lập. Khi không có adapter, controller áp dụng di chuyển cục bộ và
kiểm tra lại vai trò/phiên hiện tại ở mỗi thao tác. Khi có adapter, controller giữ
luồng chờ xử lý và đối soát dữ liệu. `loadBoard` phải trả đúng bảng được yêu cầu,
các danh sách/thẻ đã sắp thứ tự và vai trò của người dùng hiện tại.
`move` nhận ý định di chuyển nội bộ dựa trên thẻ liền kề, chưa phải payload HTTP
đã thống nhất: các thẻ liền kề được tính sau khi loại thẻ đang kéo;
`null` biểu thị biên danh sách.

Luồng dùng adapter chờ tải xong mới cho phép ghi, kiểm tra lại vai trò/phiên,
chỉ cho phép một lần di chuyển đang chờ trên mỗi bảng kể cả khi component bị tháo
rồi gắn lại, và đối soát trước khi mở khóa. Không tự gửi lại yêu cầu ghi khi kết
quả mạng chưa rõ. Lỗi 4xx xác định sẽ hoàn tác di chuyển nếu an toàn; 401/403 chặn
các thao tác kéo tiếp theo. Các lỗi khác sẽ tải lại dữ liệu; đối soát thất bại
thì cần chủ động thử lại. Việc kiểm tra thế hệ yêu cầu, danh tính người dùng và sự
tồn tại của bảng giúp loại phản hồi đã lỗi thời. Hủy yêu cầu không chứng minh BE
đã hoàn tác.

Tham số thứ ba trong `createMoveController(port, undefined, writer)` nối contract
chỉ ghi dùng trong môi trường thật mà không cần adapter đọc toàn bộ bản chụp dữ
liệu. Không tự thực hiện lại các lần di chuyển cũ chưa lưu. `moveApi.test.tsx`
kiểm tra payload PATCH, định danh trong phản hồi, hoàn tác, khóa khi chờ xử lý,
kiểm soát quyền, làm mới token và đọc hoạt động bằng HTTP mô phỏng. Test trình
duyệt `e2e/move-activity-api.spec.ts` kiểm tra kéo bằng chuột, PATCH thành công/
thất bại, mở lại Modal và hiển thị `CARD_MOVED` từ GET mô phỏng. Chạy bằng:

```sh
pnpm --filter web exec playwright test e2e/move-activity-api.spec.ts
```

Các test này không chạy với API/cơ sở dữ liệu thật và không chứng minh nhật ký
kiểm toán đã được lưu bền vững trên server.

## Phối hợp với PBI-023

Chỉnh sửa tiêu đề vẫn nằm trong `KanbanCard`/`KanbanColumn`. Toàn bộ tiêu đề và
nền thẻ là vùng kéo; tay nắm/biểu tượng kéo cùng CSS liên quan đã được bỏ. Chuột
phải di chuyển 8px mới kích hoạt kéo. Cảm ứng dùng thao tác giữ 250ms với ngưỡng
dịch chuyển 8px: di chuyển trước khi kích hoạt sẽ hủy lần kéo đang chờ và cho phép
cuộn bình thường bằng cơ chế gốc của trình duyệt. Thẻ giữ `touch-action: auto`,
không dùng `touch-action: none`.

Thẻ vẫn có vai trò `listitem` và chỉ nhận focus khi được phép kéo.
Space/Enter bắt đầu kéo hoặc thả, phím mũi tên chọn vị trí/danh sách, Escape hủy;
focus đi theo thẻ sau khi di chuyển. Không cần tay nắm riêng khi dùng bàn phím.

`cardActivation.ts` loại trừ các phần tử con thuộc button, input, textarea,
select, link, contenteditable, vai trò ARIA có tương tác, `data-no-drag` và
`data-drag-interactive`. Kích hoạt bằng bàn phím chỉ bắt đầu từ phần tử gốc của
thẻ đang nhận focus. Các điều khiển chỉnh sửa trực tiếp hoặc tùy chỉnh mới có thể
được loại khỏi vùng kéo mà không cần tự triển khai logic sensor.
`SortableKanbanCard.isEditing` tắt mọi cách kích hoạt kéo của thẻ đó;
`DroppableCardList.isCardEditing(cardId)` chuyển tiếp trạng thái do PBI-023 quản lý.
`KanbanCard`/`SortableKanbanCard` nhận `children` để ghép trình chỉnh sửa và các
thao tác. Cần truyền trạng thái đang chỉnh sửa khi tích hợp tính năng sửa trực tiếp.

Input/contenteditable nhận focus cũng hủy hẳn thao tác kéo đang diễn ra. Sau khi
kéo, trình xử lý click/double-click ở giai đoạn capture của thẻ chặn các click
chuột/cảm ứng phát sinh sau thao tác thả trong tối đa 700ms, kể cả khi danh sách
được gắn lại. Một thao tác con trỏ/phím mới sẽ xóa chặn để tương tác tiếp theo
hoạt động bình thường. Các điều khiển thêm thẻ/danh sách nằm ngoài vùng kéo.
Đối soát kết hợp thứ tự với dữ liệu hiện tại, giữ tiêu đề đã sửa và thẻ mới được
thêm trong lúc chờ yêu cầu. Toàn bộ hành vi chỉnh sửa trực tiếp vẫn cần kiểm thử
hồi quy tích hợp khi PBI-023 sẵn sàng.

## Kiểm tra

- `pnpm.cmd --filter web test`: chạy Vitest trên Node và test component bằng
  jsdom thông qua chỉ thị ở từng file. Test DOM không xác minh được bố cục và tọa
  độ thực trên trình duyệt.
- `pnpm.cmd --filter web test:browser`: Playwright dùng Google Chrome đã cài
  (`channel: chrome`) và điểm vào `/` của ứng dụng chính, điều hướng từ Workspace
  đến bảng mà không dùng `?data=mock`. Chỉ khởi động FE, dùng `envDir: false`,
  không dùng thông tin đăng nhập hoặc file môi trường thật. Trace được lưu trong
  cache thuộc `node_modules` đã được Git bỏ qua.
- `pnpm.cmd --filter web typecheck`, `lint`, `build`.

Test trình duyệt bao phủ sắp thứ tự/chuyển danh sách/danh sách rỗng/các vị trí
biên bằng con trỏ, vị trí đánh dấu chỗ thả, hủy bằng Escape hoặc thả ra ngoài,
di chuyển và focus bằng bàn phím, giữ cảm ứng và vuốt cuộn bằng cơ chế gốc,
bắt đầu kéo từ tiêu đề/nền bằng chuột, click có dịch chuyển dưới ngưỡng, chặn
click sau khi thả, loại trừ các điều khiển, thêm thẻ/focus, đổi tên danh sách và
quyền tải từ server ghi đè vai trò Admin trong cache. Test chèn điều khiển và
trình xử lý chi tiết/chỉnh sửa giả lập vào thẻ để kiểm tra ranh giới tương tác
sau này, không triển khai PBI-023. Các test này không kiểm tra API thật, thực thi
phân quyền ở BE, xung đột trên server hay lưu bền vững trong cơ sở dữ liệu sau F5.
Ca kiểm tra trình duyệt PBI-013 xác minh F5 từ cache FE.

`e2e/main-app.ts` tạo trạng thái xác thực giả lập không có token và dữ liệu cache
danh sách/thẻ giả lập với UUID và khóa thứ tự theo dạng server. File này mô phỏng
phản hồi API metadata/tạo/đổi tên/di chuyển hiện có. Chỉ fixture server kiểm thử
import schema BE và bộ kiểm tra khóa của bộ cấp khóa để xác minh `position` được
gửi lên trước khi trả lại giá trị đó. Phải tạo sẵn dữ liệu danh sách/thẻ vì API
đọc metadata BE hiện có không tải chúng. Yêu cầu API không nhận diện được sẽ bị
hủy và làm test thất bại. Test kiểm tra các yêu cầu di chuyển mong đợi, không ghi
khi thao tác bị hủy hoặc không đủ quyền, và không làm mất/trùng thẻ. Đây là tương
tác FE thực trên trình duyệt với dữ liệu mô phỏng, không phải test API/cơ sở dữ liệu.

## Rà soát file và thư viện phụ thuộc

Đã bỏ `mockAdapter.ts` chỉ dùng cho DnD vì luồng cục bộ của controller không cần
adapter. Đã bỏ `e2e/fixture.html` và `fixture.tsx` vì test hiện dùng điểm vào bình
thường của ứng dụng. Các import liên quan và cấu hình chế độ test riêng cũng đã
được bỏ. Chế độ mock hiện có của dự án được giữ nguyên. Giữ lại
model/controller/storePort, các component và test DnD, lớp trừu tượng adapter,
cấu hình/script Playwright và tài liệu bàn giao này để kiểm tra hiện tại và tích
hợp BE sau này.

Mọi thư viện phụ thuộc đã thêm vẫn đang được dùng: dnd-kit core/sortable/utilities
cho DnD, Testing Library React/DOM và jsdom cho test component, Playwright cho
test trình duyệt trên ứng dụng chính. Không xóa thư viện hay file thuộc PBI khác.
