# PBI-020 Table View FE

Điểm tích hợp: `components/KanbanBoard.tsx` đặt `BoardViews boardId={board.id}`
ngay sau tiêu đề Board và bọc phần nội dung Kanban hiện có. Cả `WorkspacePage`
và `BoardLayoutPreview` dùng màn hình này nên cùng có tab Kanban/Table View.
Chưa có List/Calendar hoặc khung chuyển view trước PBI này.
`TableView` cũng có thể dùng độc lập với prop `boardId`.

Contract đối chiếu bằng `git show origin/feature/PBI-020-Table-View-be:docs/pbi-020-card-list-api.md`;
không merge BE. `tableApi.ts` kiểm tra toàn bộ envelope bằng Zod, sử dụng
`apiRequest` và auth store hiện có cho Bearer, refresh và kiểm tra phiên đăng nhập.
Chỉ gửi `limit=50&offset=...`; offset tiếp theo lấy nguyên từ API.
Label color là chuỗi theo contract BE (palette có tên dùng màu của Kanban;
màu CSS khác hiển thị trực tiếp). Hạn chót dùng `formatDueDate` của Kanban.

Mock: `?data=mock`, endpoint đọc Board trong mock store và phân trang tại
mock transport. Table View không cắt trang hoặc tính offset. Khi rời tab rồi
quay lại, dữ liệu được tải mới từ offset=0.

Kiểm thử tự động dùng dữ liệu tổng hợp, không truy cập tài khoản hay dữ liệu thật:

- `pnpm --filter web test` (component, API client, Zod và mock endpoint).
- `pnpm --filter web exec playwright test e2e/table-view.spec.ts` (luồng Board
  hiện có, 5 cột, tiêu đề rút gọn và cuộn ngang thực tế trên trình duyệt;
  HTTP được giả lập).

API thật cần BE có endpoint PBI-020 và phiên đăng nhập vào Board thử nghiệm.
Test HTTP giả lập không chứng minh kết nối BE/PostgreSQL. Không dùng `.env`,
thông tin đăng nhập hay Board dữ liệu thật để chạy các test trên.
