# Kịch bản kiểm thử Gherkin: Tính năng Tạo Card công việc

Tính năng này cho phép người dùng thêm một thẻ công việc (Card) mới vào các cột trên bảng Kanban của hệ thống FlowBoard.

## 1. Scenario: Người dùng tạo thẻ công việc mới thành công

- **Given** tôi đang ở màn hình Bảng Kanban (Board) của dự án FlowBoard.
- **When** tôi nhấn vào nút "Thêm thẻ" (+) ở cột "To Do", nhập tên thẻ là "Phân tích yêu cầu hệ thống" và nhấn nút "Lưu".
- **Then** thẻ "Phân tích yêu cầu hệ thống" sẽ hiển thị ở vị trí cuối cùng trong cột "To Do" và form nhập liệu được đóng lại.

## 2. Scenario: Báo lỗi khi người dùng để trống tên thẻ công việc

- **Given** tôi đang ở màn hình Bảng Kanban (Board) của dự án FlowBoard.
- **When** tôi nhấn vào nút "Thêm thẻ" ở cột "In Progress", để trống ô nhập tên thẻ và nhấn nút "Lưu".
- **Then** hệ thống không tạo thẻ mới, hiển thị thông báo lỗi "Tên thẻ không được để trống" và giữ nguyên form nhập liệu.

## 3. Scenario: Hủy thao tác tạo thẻ công việc mới

- **Given** tôi đang mở form nhập liệu để tạo thẻ mới ở cột "Done".
- **When** tôi đã nhập tên thẻ là "Viết tài liệu API" nhưng sau đó nhấn nút "Hủy" (Cancel).
- **Then** form nhập liệu bị đóng lại và không có thẻ "Viết tài liệu API" nào được tạo thêm trong cột "Done".
