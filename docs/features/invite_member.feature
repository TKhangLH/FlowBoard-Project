Feature: Mời thành viên vào Board/Workspace
  Để cộng tác với người khác trên FlowBoard
  Với tư cách là một Admin của Workspace hoặc Board
  Tôi muốn mời người khác tham gia bằng email hoặc link và gán vai trò cho họ

  Background:
    Given Người dùng "Admin User" có vai trò "Admin" trong Board "Dự án FlowBoard"
    And Người dùng "Member User" có vai trò "Member" trong Board "Dự án FlowBoard"
    And Người dùng "Observer User" có vai trò "Observer" trong Board "Dự án FlowBoard"
    And Email "already_member@example.com" đã là thành viên của "Dự án FlowBoard"
    And Email "not_registered@example.com" chưa có tài khoản FlowBoard
    And Email "registered_not_member@example.com" đã có tài khoản FlowBoard nhưng chưa là thành viên của "Dự án FlowBoard"

  Scenario: Admin mời thành viên mới bằng email thành công
    Given "Admin User" đang xem Board "Dự án FlowBoard"
    When "Admin User" mở modal "Mời thành viên"
    And Nhập email "new_member@example.com"
    And Chọn vai trò "Member"
    And Nhấn nút "Gửi lời mời"
    Then Một lời mời được tạo với email "new_member@example.com" và vai trò "Member"
    And Email mời được gửi đến "new_member@example.com" thông qua Email Service (PBI-041)
    And "new_member@example.com" hiển thị trong danh sách lời mời đang chờ

  Scenario: Admin tạo và chia sẻ link mời
    Given "Admin User" đang xem Board "Dự án FlowBoard"
    When "Admin User" mở modal "Mời thành viên"
    And Chọn tùy chọn "Tạo link mời"
    And Chọn vai trò "Observer" cho link
    And Nhấn nút "Tạo link"
    Then Một link mời duy nhất được tạo cho Board "Dự án FlowBoard" với vai trò "Observer"
    And Link này có thể được sao chép và chia sẻ

  Scenario: Người dùng mới chấp nhận lời mời qua email (đăng ký nếu cần)
    Given Người dùng "not_registered@example.com" nhận được email mời hợp lệ cho Board "Dự án FlowBoard"
    When Người dùng nhấp vào link mời trong email
    And Được chuyển hướng đến trang đăng ký/đăng nhập FlowBoard
    And Người dùng "not_registered@example.com" đăng ký tài khoản mới thành công
    Then Tài khoản "not_registered@example.com" được tạo
    And Người dùng được thêm vào Board "Dự án FlowBoard" với vai trò được mời
    And Lời mời được đánh dấu là đã chấp nhận

  Scenario: Người dùng hiện có chấp nhận lời mời qua email
    Given Người dùng "registered_not_member@example.com" nhận được email mời hợp lệ cho Board "Dự án FlowBoard"
    When Người dùng nhấp vào link mời trong email
    And Được chuyển hướng đến trang đăng nhập FlowBoard
    And Người dùng "registered_not_member@example.com" đăng nhập thành công
    Then Người dùng được thêm vào Board "Dự án FlowBoard" với vai trò được mời
    And Lời mời được đánh dấu là đã chấp nhận

  Scenario: Admin quản lý lời mời đang chờ (thu hồi, đổi vai trò)
    Given "Admin User" đã gửi lời mời đến "pending_invite@example.com" với vai trò "Member"
    When "Admin User" xem danh sách lời mời đang chờ
    And Chọn "pending_invite@example.com"
    And Thay đổi vai trò thành "Observer"
    And Nhấn "Lưu"
    Then Vai trò của lời mời "pending_invite@example.com" được cập nhật thành "Observer"
    When "Admin User" chọn "pending_invite@example.com"
    And Nhấn "Thu hồi lời mời"
    And Xác nhận
    Then Lời mời đến "pending_invite@example.com" bị thu hồi và không còn hợp lệ

  Scenario: Admin xóa thành viên khỏi Board
    Given "Admin User" đang xem danh sách thành viên của Board "Dự án FlowBoard"
    And "Member User" là thành viên của Board
    When "Admin User" chọn "Member User"
    And Nhấn "Xóa khỏi Board"
    And Xác nhận
    Then "Member User" không còn là thành viên của "Dự án FlowBoard"

  # --- Tình huống biên RBAC ---
  Scenario: Member/Observer không thể mời, xóa hoặc thay đổi vai trò thành viên
    Given "Member User" đang đăng nhập
    When "Member User" cố gắng mở modal "Mời thành viên"
    Then Tùy chọn "Mời thành viên" không hiển thị hoặc bị vô hiệu hóa
    When "Member User" cố gắng xóa "Observer User" khỏi Board
    Then Tùy chọn xóa thành viên không hiển thị hoặc bị vô hiệu hóa
    When "Observer User" cố gắng thay đổi vai trò của "Member User"
    Then Tùy chọn thay đổi vai trò không hiển thị hoặc bị vô hiệu hóa
    And Nếu cố gắng gọi API, hệ thống trả về lỗi 403 Forbidden

  Scenario: Không thể mời một email đã là thành viên của Board
    Given "Admin User" đang cố gắng mời "already_member@example.com" vào Board "Dự án FlowBoard"
    When "Admin User" nhập email "already_member@example.com"
    And Nhấn "Gửi lời mời"
    Then Hệ thống hiển thị thông báo lỗi "Email này đã là thành viên của Board"
    And Lời mời không được tạo

  Scenario: Xử lý link mời hết hạn hoặc bị thu hồi
    Given Một link mời đã được tạo nhưng sau đó đã hết hạn hoặc bị "Admin User" thu hồi
    When Một người dùng nhấp vào link mời đó
    Then Hệ thống hiển thị thông báo lỗi "Liên kết mời không hợp lệ hoặc đã hết hạn."
    And Người dùng không thể chấp nhận lời mời

  Scenario: Trang invite token khi người dùng chưa đăng nhập
    Given Một link mời hợp lệ và người dùng chưa đăng nhập
    When Người dùng truy cập trang `/invite/:token`
    Then Hệ thống chuyển hướng người dùng đến trang đăng nhập/đăng ký
    And Sau khi đăng nhập/đăng ký thành công, người dùng được tự động thêm vào Board