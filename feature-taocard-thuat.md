Feature: Tạo Card mới

Scenario: Tạo Card thành công
Given tôi đang ở màn hình Bảng Kanban
When tôi nhấn "Thêm thẻ", nhập tên "Thiết kế Database" và nhấn "Lưu"
Then thẻ "Thiết kế Database" sẽ xuất hiện ở cuối cột

Scenario: Không nhập tên Card
Given tôi đang ở màn hình Bảng Kanban
When tôi nhấn "Thêm thẻ", để trống tên và nhấn "Lưu"
Then hệ thống báo lỗi yêu cầu nhập tên thẻ

Scenario: Hủy tạo Card
Given tôi đang ở màn hình Bảng Kanban
When tôi nhấn "Thêm thẻ", nhập tên "Tạo API" nhưng nhấn "Hủy"
Then thẻ mới không được tạo ra