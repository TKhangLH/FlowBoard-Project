Feature: Tạo thẻ công việc
  Là thành viên board
  Tôi muốn tạo thẻ trong một danh sách
  Để ghi nhận công việc cần thực hiện

  Scenario: Tạo thẻ với tiêu đề hợp lệ
    Given tôi đã đăng nhập với vai trò Member của board
    And board có danh sách "Cần làm"
    When tôi tạo thẻ "Viết tài liệu" trong danh sách "Cần làm"
    Then thẻ "Viết tài liệu" xuất hiện trong danh sách "Cần làm"
    And thẻ vẫn hiển thị sau khi tải lại trang

  Scenario: Không tạo thẻ khi tiêu đề rỗng
    Given tôi đã đăng nhập với vai trò Member của board
    And tôi đang nhập thông tin thẻ mới trong danh sách "Cần làm"
    When tôi để trống tiêu đề và gửi yêu cầu tạo thẻ
    Then hệ thống thông báo tiêu đề không được để trống
    And không có thẻ mới được tạo

  Scenario: Observer không được tạo thẻ
    Given tôi đã đăng nhập với vai trò Observer của board
    And board có danh sách "Cần làm"
    When tôi gửi yêu cầu tạo thẻ trong danh sách "Cần làm"
    Then hệ thống từ chối vì tôi không có quyền chỉnh sửa
    And không có thẻ mới được tạo