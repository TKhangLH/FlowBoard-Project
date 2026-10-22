Feature: Tạo Card mới
  Là người dùng FlowBoard
  Tôi muốn tạo Card mới trong một cột của bảng
  Để ghi nhận và theo dõi công việc

  Scenario: Tạo Card thành công với tiêu đề hợp lệ
    Given người dùng đang mở một bảng và chọn cột "To Do"
    When người dùng chọn "Tạo Card"
    And nhập tiêu đề "Hoàn thiện giao diện đăng nhập"
    And xác nhận tạo Card
    Then Card mới được tạo trong cột "To Do"
    And tiêu đề Card hiển thị là "Hoàn thiện giao diện đăng nhập"

  Scenario: Không tạo Card khi thiếu tiêu đề
    Given người dùng đang mở một bảng và chọn cột "To Do"
    When người dùng chọn "Tạo Card"
    And để trống tiêu đề
    And xác nhận tạo Card
    Then Card mới không được tạo
    And thông báo yêu cầu nhập tiêu đề được hiển thị

  Scenario: Card mới vẫn tồn tại sau khi tải lại bảng
    Given người dùng đang mở một bảng và chọn cột "To Do"
    When người dùng tạo Card với tiêu đề "Kiểm thử luồng tạo Card"
    And tải lại bảng
    Then Card "Kiểm thử luồng tạo Card" vẫn hiển thị trong cột "To Do"