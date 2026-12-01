# Bảng dữ liệu

`KanbanBoard` gắn `BoardViews` cho bốn chế độ xem. `TableView` gọi API danh sách thẻ theo trang qua `tableApi.ts`, xác minh dữ liệu bằng Zod và dùng `nextOffset` trả về từ máy chủ. Giao diện hỗ trợ sắp xếp theo tiêu đề hoặc hạn chót, lọc theo danh sách, người phụ trách, nhãn và hạn chót, cùng gom nhóm theo danh sách.

Nút **Thêm thẻ** dùng chung với Danh sách và Lịch. Mở một hàng để sửa hoặc lưu trữ thẻ trong hộp thoại chi tiết. Khi sự kiện WebSocket cập nhật dữ liệu bảng dùng chung, Table View tải lại truy vấn đang chọn. Bộ nhớ theo phiên chỉ tái sử dụng trang khi còn mới và nguồn dữ liệu chưa đổi.

Lựa chọn chế độ xem, sắp xếp, bộ lọc và cột ẩn thuộc từng người dùng và từng bảng. Đọc thêm [cấu hình chế độ xem](../../../../../../docs/features/view_state_persist.feature) và [kiểm thử](../../../../../../docs/testing.md).
