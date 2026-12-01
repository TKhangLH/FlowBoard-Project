# Đề xuất màn hình cài đặt bảng. Bản hiện tại có quản lý thành viên, lời mời và lưu trữ bảng.
@planned
Feature: Cài đặt Board (Board Settings)
  Để quản lý các tùy chọn cấu hình cho một Board
  Với tư cách là một Admin của Board
  Tôi muốn có thể thay đổi các cài đặt khác nhau của Board

  Background:
    Given Người dùng "Admin User" có vai trò "Admin" trong Board "Dự án FlowBoard"
    And Người dùng "Member User" có vai trò "Member" trong Board "Dự án FlowBoard"

  Scenario: Admin đổi tên Board thành công
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    When "Admin User" nhập tên mới "Dự án FlowBoard Mới" vào trường "Tên Board"
    And Nhấn "Lưu thay đổi"
    Then Tên của Board "Dự án FlowBoard" được cập nhật thành "Dự án FlowBoard Mới"
    And Tên mới hiển thị trên giao diện Board và danh sách Board
    And Hệ thống ghi nhận hoạt động: "Admin User đã đổi tên Board từ 'Dự án FlowBoard' thành 'Dự án FlowBoard Mới'"

  Scenario: Admin thay đổi quyền truy cập mặc định cho thành viên mới
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    And Quyền mặc định hiện tại cho thành viên mới là "Member"
    When "Admin User" chọn "Observer" từ danh sách tùy chọn "Quyền mặc định thành viên mới"
    And Nhấn "Lưu thay đổi"
    Then Quyền mặc định cho thành viên mới tham gia Board được cập nhật thành "Observer"
    And Khi một thành viên mới được mời, họ sẽ nhận vai trò "Observer" theo mặc định

  # --- Tình huống biên ---
  Scenario: Admin đổi tên Board thất bại do tên trống
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    When "Admin User" xóa hết nội dung trong trường "Tên Board" (để trống)
    And Nhấn "Lưu thay đổi"
    Then Hệ thống hiển thị thông báo lỗi "Tên Board không được để trống"
    And Tên Board không thay đổi

  Scenario: Admin đổi tên Board thất bại do tên quá dài
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    When "Admin User" nhập một chuỗi ký tự rất dài (> [BOARD_NAME_MAX_LENGTH] ký tự) vào trường "Tên Board"
    And Nhấn "Lưu thay đổi"
    Then Hệ thống hiển thị thông báo lỗi "Tên Board quá dài, tối đa [BOARD_NAME_MAX_LENGTH] ký tự"
    And Tên Board không thay đổi

  Scenario: Admin đổi tên Board thất bại do trùng tên trong cùng Workspace
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    And Một Board khác "Dự án Khác" đã tồn tại trong cùng Workspace
    When "Admin User" nhập tên "Dự án Khác" vào trường "Tên Board"
    And Nhấn "Lưu thay đổi"
    Then Hệ thống hiển thị thông báo lỗi "Tên Board đã tồn tại trong Workspace này"
    And Tên Board không thay đổi

  Scenario: Member không có quyền truy cập cài đặt Board
    Given "Member User" đang đăng nhập
    When "Member User" cố gắng truy cập trang cài đặt của Board "Dự án FlowBoard"
    Then Hệ thống hiển thị thông báo lỗi "Bạn không có quyền truy cập trang này"
    And "Member User" không thể xem hoặc chỉnh sửa bất kỳ cài đặt nào của Board

  Scenario: Xử lý lỗi hệ thống khi cập nhật cài đặt Board
    Given "Admin User" đang xem cài đặt của Board "Dự án FlowBoard"
    And Hệ thống gặp lỗi khi lưu cài đặt (ví dụ: API trả về lỗi 500)
    When "Admin User" thay đổi tên Board thành "Board Tạm thời"
    And Nhấn "Lưu thay đổi"
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi khi cập nhật cài đặt Board. Vui lòng thử lại sau."
    And Tên Board "Dự án FlowBoard" không thay đổi trên giao diện