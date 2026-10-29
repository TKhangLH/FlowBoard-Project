Feature: Phân quyền người dùng trên Board
  Với vai trò là một Admin, tôi muốn phân quyền cho những người tham gia Board,
  để kiểm soát ai có quyền xem hoặc chỉnh sửa công việc.

  Background:
    Given Một Board có tên "Dự án FlowBoard" tồn tại
    And Người dùng "Admin User" với vai trò "Admin" là thành viên của "Dự án FlowBoard"
    And Người dùng "Member User" với vai trò "Member" là thành viên của "Dự án FlowBoard"
    And Người dùng "Observer User" với vai trò "Observer" là thành viên của "Dự án FlowBoard"
    And Người dùng "Guest User" không phải là thành viên của "Dự án FlowBoard"
    And Một List có tên "Công việc chung" tồn tại trong "Dự án FlowBoard"
    And Một Card có tên "Fix bug đăng nhập" tồn tại trong List "Công việc chung"
    And Một List có tên "Nhiệm vụ quan trọng" tồn tại trong "Dự án FlowBoard"
    And Một Card có tên "Review Codebase" tồn tại trong List "Nhiệm vụ quan trọng"

  Scenario: Admin có toàn quyền quản lý Board và thành viên
    Given "Admin User" đang đăng nhập
    When "Admin User" thực hiện hành động "thêm thành viên mới 'New Member' với vai trò 'Member'" vào "Dự án FlowBoard"
    Then "New Member" được thêm thành công vào "Dự án FlowBoard" với vai trò "Member"
    When "Admin User" thực hiện hành động "xóa 'Member User'" khỏi "Dự án FlowBoard"
    Then "Member User" không còn là thành viên của "Dự án FlowBoard"
    When "Admin User" thực hiện hành động "xóa Board 'Dự án FlowBoard'"
    Then "Dự án FlowBoard" bị xóa thành công

  Scenario: Member có quyền tương tác với List và Card nhưng không thể xóa Board hoặc quản lý thành viên
    Given "Member User" đang đăng nhập
    When "Member User" thực hiện hành động "tạo một List mới có tên 'Backlog'" trong "Dự án FlowBoard"
    Then Một List có tên "Backlog" được tạo thành công
    When "Member User" thực hiện hành động "tạo một Card mới có tên 'Tạo tính năng A'" trong List 'Backlog'
    Then Một Card có tên "Tạo tính năng A" được tạo thành công trong List "Backlog"
    When "Member User" thực hiện hành động "cập nhật Card 'Tạo tính năng A' với mô tả 'Thêm chi tiết về tính năng A'"
    Then Card "Tạo tính năng A" có mô tả 'Thêm chi tiết về tính năng A'
    When "Member User" thực hiện hành động "xóa Card 'Tạo tính năng A'"
    Then Card "Tạo tính năng A" bị xóa thành công
    When "Member User" thực hiện hành động "xóa List 'Backlog'"
    Then List "Backlog" bị xóa thành công
    When "Member User" thực hiện hành động "xóa Board 'Dự án FlowBoard'"
    Then API trả về lỗi 403 Forbidden
    # Kịch bản biên: Member cố gắng quản lý thành viên
    When "Member User" thực hiện hành động "thêm thành viên mới 'New Guest' với vai trò 'Member'" vào "Dự án FlowBoard"
    Then API trả về lỗi 403 Forbidden
    When "Member User" thực hiện hành động "thay đổi vai trò của 'Observer User' thành 'Member'"
    Then API trả về lỗi 403 Forbidden
    When "Member User" thực hiện hành động "xóa 'Observer User'" khỏi "Dự án FlowBoard"
    Then API trả về lỗi 403 Forbidden

  Scenario: Observer chỉ có quyền đọc và bị chặn mọi thao tác tạo/sửa/xóa
    Given "Observer User" đang đăng nhập
    When "Observer User" thực hiện hành động "xem thông tin Board 'Dự án FlowBoard'"
    Then Thông tin Board "Dự án FlowBoard" được hiển thị thành công
    When "Observer User" thực hiện hành động "tạo một List mới có tên 'Doing'" trong "Dự án FlowBoard"
    Then API trả về lỗi 403 Forbidden
    When "Observer User" thực hiện hành động "sửa tên List 'Công việc chung' thành 'In Progress'"
    Then API trả về lỗi 403 Forbidden
    When "Observer User" thực hiện hành động "cập nhật Card 'Fix bug đăng nhập' với mô tả 'Đã kiểm tra log'"
    Then API trả về lỗi 403 Forbidden
    When "Observer User" thực hiện hành động "xóa Card 'Fix bug đăng nhập'"
    Then API trả về lỗi 403 Forbidden
    When "Observer User" thực hiện hành động "thêm thành viên mới 'Another User' vào 'Dự án FlowBoard'"
    Then API trả về lỗi 403 Forbidden
    When "Observer User" thực hiện hành động "xóa Board 'Dự án FlowBoard'"
    Then API trả về lỗi 403 Forbidden

Scenario: Người dùng không phải thành viên cố gắng truy cập hoặc thao tác
    Given "Guest User" đang đăng nhập
    When "Guest User" thực hiện hành động "xem thông tin Board 'Dự án FlowBoard'"
    Then API trả về lỗi 403 Forbidden
    When "Guest User" thực hiện hành động "tạo một List mới có tên 'Temporary List'" trong "Dự án FlowBoard"
    Then API trả về lỗi 403 Forbidden
    When "Guest User" thực hiện hành động "xóa Board 'Dự án FlowBoard'"
    Then API trả về lỗi 403 Forbidden
    When "Guest User" thực hiện hành động "cập nhật Card 'Fix bug đăng nhập' với mô tả 'Guest updated'"
    Then API trả về lỗi 403 Forbidden
    When "Guest User" thực hiện hành động "xóa List 'Công việc chung'"
    Then API trả về lỗi 403 Forbidden

  Scenario: Thay đổi vai trò của người dùng
    Given "Admin User" đang đăng nhập
    When "Admin User" thực hiện hành động "thay đổi vai trò của 'Member User' thành 'Observer'"
    Then Vai trò của "Member User" là "Observer"
    # Xác minh quyền sau khi thay đổi vai trò
    And "Member User" không thể thực hiện hành động "tạo một List mới có tên 'New List After Downgrade'" trong "Dự án FlowBoard"
    And API trả về lỗi 403 Forbidden
    When "Admin User" thực hiện hành động "thay đổi vai trò của 'Observer User' thành 'Member'"
    Then Vai trò của "Observer User" là "Member"
    # Xác minh quyền sau khi thay đổi vai trò
    And "Observer User" có thể thực hiện hành động "tạo một List mới có tên 'New List After Upgrade'" trong "Dự án FlowBoard"
    And Một List có tên "New List After Upgrade" được tạo thành công

  Scenario: Admin cố gắng xóa chính mình hoặc hạ cấp vai trò của chính mình
    Given "Admin User" đang đăng nhập
    When "Admin User" thực hiện hành động "xóa 'Admin User'" khỏi "Dự án FlowBoard"
    Then API trả về lỗi 403 Forbidden (hoặc lỗi phù hợp khác nếu hệ thống không cho phép admin tự xóa/hạ cấp)
    When "Admin User" thực hiện hành động "thay đổi vai trò của 'Admin User' thành 'Member'"
    Then API trả về lỗi 403 Forbidden (hoặc lỗi phù hợp khác nếu hệ thống không cho phép admin tự hạ cấp)

  Scenario: Admin có toàn quyền tương tác với List và Card
    Given "Admin User" đang đăng nhập
    When "Admin User" thực hiện hành động "tạo một List mới có tên 'Admin List'" trong "Dự án FlowBoard"
    Then Một List có tên "Admin List" được tạo thành công
    When "Admin User" thực hiện hành động "tạo một Card mới có tên 'Admin Card'" trong List 'Admin List'
    Then Một Card có tên "Admin Card" được tạo thành công trong List "Admin List"
    When "Admin User" thực hiện hành động "cập nhật Card 'Admin Card' với mô tả 'Admin updated card'"
    Then Card "Admin Card" có mô tả 'Admin updated card'
    When "Admin User" thực hiện hành động "xóa Card 'Admin Card'"
    Then Card "Admin Card" bị xóa thành công
    When "Admin User" thực hiện hành động "xóa List 'Admin List'"
    Then List "Admin List" bị xóa thành công

  Scenario: Người dùng cố gắng thao tác với tài nguyên không tồn tại
    Given "Member User" đang đăng nhập
    When "Member User" thực hiện hành động "cập nhật List có ID 'non-existent-list-id' với tên 'Updated Name'"
    Then API trả về lỗi 404 Not Found
    When "Member User" thực hiện hành động "xóa Card có ID 'non-existent-card-id'"
    Then API trả về lỗi 404 Not Found
    When "Admin User" đang đăng nhập
    When "Admin User" thực hiện hành động "xóa Board có ID 'non-existent-board-id'"
    Then API trả về lỗi 404 Not Found
