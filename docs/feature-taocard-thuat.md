# Feature: Tạo thẻ công việc (Card) mới trên Bảng Kanban

Với vai trò là một thành viên trong dự án FlowBoard
Tôi muốn tạo các thẻ công việc (Card) mới trong từng cột trạng thái
Để theo dõi và quản lý tiến độ công việc trên bảng Kanban.

---

Scenario 1: Người dùng tạo một thẻ công việc (Card) mới thành công
Given tôi đã đăng nhập và đang ở màn hình Bảng Kanban (Board) của dự án
And trên bảng đang hiển thị cột trạng thái "To Do"
When tôi nhấn vào nút "Thêm thẻ" ở cột "To Do"
And tôi nhập tên thẻ là "Thiết kế Database" rồi nhấn nút "Lưu"
Then thẻ "Thiết kế Database" sẽ được tạo và xuất hiện ở cuối cột "To Do"
And tổng số lượng thẻ trong cột "To Do" tăng thêm 1.

Scenario 2: Hệ thống báo lỗi khi người dùng để trống tên Card
Given tôi đang ở màn hình Bảng Kanban (Board) của dự án
When tôi nhấn vào nút "Thêm thẻ" ở cột "To Do"
And tôi để trống ô nhập tên thẻ (hoặc chỉ nhập khoảng trắng) rồi nhấn nút "Lưu"
Then hệ thống hiển thị thông báo lỗi "Vui lòng nhập tên thẻ công việc"
And biểu mẫu tạo thẻ vẫn giữ nguyên để người dùng nhập lại
And không có thẻ mới nào được thêm vào cột "To Do".

Scenario 3: Người dùng hủy thao tác trong lúc đang tạo Card mới
Given tôi đang ở màn hình Bảng Kanban (Board) của dự án
When tôi nhấn vào nút "Thêm thẻ" ở cột "To Do" và nhập tên thẻ là "Tạo API đăng nhập"
And tôi đổi ý và nhấn vào nút "Hủy" (hoặc nhấn phím Esc)
Then khung nhập thông tin tạo thẻ sẽ đóng lại
And thẻ "Tạo API đăng nhập" không xuất hiện trong cột "To Do".