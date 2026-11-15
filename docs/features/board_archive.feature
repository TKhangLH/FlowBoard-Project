Feature: Lưu trữ, Khôi phục và Xóa vĩnh viễn Board
  Để quản lý các Board không còn sử dụng nhưng vẫn có thể phục hồi khi cần
  Với tư cách là một Admin của Workspace
  Tôi muốn có thể lưu trữ, khôi phục hoặc xóa vĩnh viễn một Board

  Background:
    Given Người dùng "Admin User" có vai trò "Admin" trong Workspace
    And Người dùng "Member User" có vai trò "Member" trong Workspace
    And Người dùng "Observer User" có vai trò "Observer" trong Workspace
    And Board "Dự án FlowBoard" tồn tại và chứa List "Cần làm" và Card "Thiết kế UI"
    And List "Cần làm" chứa 2 comments

  Scenario: Admin lưu trữ một Board thành công
    Given "Admin User" đang xem danh sách các Board
    When "Admin User" chọn tùy chọn "Lưu trữ Board" cho "Dự án FlowBoard"
    And Xác nhận hành động
    Then Board "Dự án FlowBoard" được đánh dấu là đã lưu trữ
    And Board "Dự án FlowBoard" không còn hiển thị trong danh sách Board chính
    And Hệ thống ghi nhận hoạt động: "Admin User đã lưu trữ Board 'Dự án FlowBoard'"

  Scenario: Board đã lưu trữ không thể truy cập hoặc chỉnh sửa
    Given Board "Dự án FlowBoard" đã được lưu trữ
    When "Admin User" cố gắng truy cập "Dự án FlowBoard"
    Then Hệ thống hiển thị thông báo "Board này đã được lưu trữ"
    And "Admin User" không thể thực hiện các thao tác chỉnh sửa (ví dụ: tạo thẻ, đổi tên list)

  Scenario: Admin khôi phục một Board đã lưu trữ thành công
    Given "Admin User" đang xem danh sách các Board đã lưu trữ
    And Board "Dự án FlowBoard" đã được lưu trữ
    When "Admin User" chọn tùy chọn "Khôi phục Board" cho "Dự án FlowBoard"
    And Xác nhận hành động
    Then Board "Dự án FlowBoard" được khôi phục
    And Board "Dự án FlowBoard" hiển thị lại trong danh sách Board chính
    And Hệ thống ghi nhận hoạt động: "Admin User đã khôi phục Board 'Dự án FlowBoard'"

  Scenario: Admin xóa vĩnh viễn một Board thành công
    Given "Admin User" đang xem danh sách các Board
    And Board "Dự án FlowBoard" tồn tại (có thể đã được lưu trữ hoặc chưa)
    When "Admin User" chọn tùy chọn "Xóa vĩnh viễn Board" cho "Dự án FlowBoard"
    And Xác nhận hộp thoại cảnh báo xóa vĩnh viễn
    Then Board "Dự án FlowBoard" và tất cả dữ liệu liên quan (list, card, comment) bị xóa khỏi hệ thống
    And Board "Dự án FlowBoard" không còn hiển thị ở bất kỳ đâu
    And Hệ thống ghi nhận hoạt động: "Admin User đã xóa vĩnh viễn Board 'Dự án FlowBoard'"

  # --- Tình huống biên RBAC ---
  Scenario: Member không thể lưu trữ, khôi phục hoặc xóa vĩnh viễn Board
    Given "Member User" đang đăng nhập
    When "Member User" cố gắng chọn tùy chọn "Lưu trữ Board" cho "Dự án FlowBoard"
    Then Tùy chọn "Lưu trữ Board" không hiển thị hoặc bị vô hiệu hóa
    When "Member User" cố gắng chọn tùy chọn "Khôi phục Board" cho một Board đã lưu trữ
    Then Tùy chọn "Khôi phục Board" không hiển thị hoặc bị vô hiệu hóa
    When "Member User" cố gắng chọn tùy chọn "Xóa vĩnh viễn Board" cho "Dự án FlowBoard"
    Then Tùy chọn "Xóa vĩnh viễn Board" không hiển thị hoặc bị vô hiệu hóa
    And Nếu cố gắng gọi API, hệ thống trả về lỗi 403 Forbidden

  Scenario: Observer không thể lưu trữ, khôi phục hoặc xóa vĩnh viễn Board
    Given "Observer User" đang đăng nhập
    When "Observer User" cố gắng chọn tùy chọn "Lưu trữ Board" cho "Dự án FlowBoard"
    Then Tùy chọn "Lưu trữ Board" không hiển thị hoặc bị vô hiệu hóa
    When "Observer User" cố gắng chọn tùy chọn "Khôi phục Board" cho một Board đã lưu trữ
    Then Tùy chọn "Khôi phục Board" không hiển thị hoặc bị vô hiệu hóa
    When "Observer User" cố gắng chọn tùy chọn "Xóa vĩnh viễn Board" cho "Dự án FlowBoard"
    Then Tùy chọn "Xóa vĩnh viễn Board" không hiển thị hoặc bị vô hiệu hóa
    And Nếu cố gắng gọi API, hệ thống trả về lỗi 403 Forbidden

  Scenario: Xóa vĩnh viễn Board rỗng
    Given "Admin User" đang xem một Board "Board Rỗng" không chứa list hoặc card nào
    When "Admin User" chọn tùy chọn "Xóa vĩnh viễn Board" cho "Board Rỗng"
    And Xác nhận hộp thoại cảnh báo xóa vĩnh viễn
    Then Board "Board Rỗng" bị xóa thành công khỏi hệ thống
    And Không có lỗi nào xảy ra do Board rỗng

  Scenario: Xử lý lỗi hệ thống khi lưu trữ/khôi phục/xóa Board
    Given "Admin User" đang đăng nhập
    And Hệ thống gặp lỗi khi thực hiện thao tác (ví dụ: API trả về lỗi 500)
    When "Admin User" cố gắng lưu trữ Board "Dự án FlowBoard"
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau."
    And Trạng thái của Board "Dự án FlowBoard" không thay đổi