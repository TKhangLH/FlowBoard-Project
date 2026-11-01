Feature: Lưu và hiển thị Nhật ký hoạt động (Activity Log) của thẻ
  Để truy xuất nguồn gốc khi có sự thay đổi thông tin trên thẻ
  Với tư cách là Quản lý
  Tôi muốn xem lại toàn bộ lịch sử tương tác trên thẻ

  Scenario: Ghi nhận hoạt động khi thẻ được tạo mới
    Given Người dùng "Admin User" tạo thẻ "Thiết kế giao diện Đăng nhập"
    Then Hệ thống ghi nhận hoạt động: "Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'"
    And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ

  Scenario: Ghi nhận hoạt động khi thẻ được đổi tên
    Given Thẻ "Thiết kế giao diện Đăng nhập" đã tồn tại
    And Người dùng "Member User" đổi tên thẻ thành "Thiết kế UI đăng nhập"
    Then Hệ thống ghi nhận hoạt động: "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'"
    And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ

  Scenario: Ghi nhận hoạt động khi thẻ được kéo sang List khác
    Given Thẻ "Thiết kế UI đăng nhập" nằm trong List "Cần làm"
    And Người dùng "Member User" kéo thẻ "Thiết kế UI đăng nhập" sang List "Đang thực hiện"
    Then Hệ thống ghi nhận hoạt động: "Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'"
    And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ

  Scenario: Ghi nhận hoạt động khi mô tả thẻ được thay đổi
    Given Thẻ "Thiết kế UI đăng nhập" có mô tả cũ là "Chưa có mô tả"
    And Người dùng "Member User" cập nhật mô tả thẻ thành "Mô tả mới về tính năng đăng nhập"
    Then Hệ thống ghi nhận hoạt động: "Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'"
    And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ

  Scenario: Ghi nhận hoạt động khi hạn chót thẻ được thay đổi
    Given Thẻ "Thiết kế UI đăng nhập" có hạn chót cũ là "30/12/2026"
    And Người dùng "Member User" thay đổi hạn chót thành "31/12/2026"
    Then Hệ thống ghi nhận hoạt động: "Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026"
    And Hoạt động này hiển thị trong Nhật ký hoạt động của thẻ

  Scenario: Hiển thị Nhật ký hoạt động trong Modal thẻ theo thứ tự thời gian mới nhất
    Given Người dùng đang xem chi tiết thẻ "Thiết kế UI đăng nhập"
    And Các hoạt động sau đã được ghi nhận cho thẻ này (thời gian giảm dần):
      | Thời gian             | Hoạt động                                                                                      |
      | 2026-01-01 10:30:00   | Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026             |
      | 2026-01-01 10:25:00   | Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'                                |
      | 2026-01-01 10:20:00   | Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'         |
      | 2026-01-01 10:15:00   | Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'    |
      | 2026-01-01 10:00:00   | Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'                                          |
    When Người dùng mở Modal chi tiết thẻ "Thiết kế UI đăng nhập"
    Then Danh sách Nhật ký hoạt động được hiển thị với hoạt động mới nhất ở trên cùng:
      | Thời gian             | Hoạt động                                                                                      |
      | 2026-01-01 10:30:00   | Member User đã thay đổi hạn chót của thẻ 'Thiết kế UI đăng nhập' thành 31/12/2026             |
      | 2026-01-01 10:25:00   | Member User đã cập nhật mô tả của thẻ 'Thiết kế UI đăng nhập'                                |
      | 2026-01-01 10:20:00   | Member User đã di chuyển thẻ 'Thiết kế UI đăng nhập' từ 'Cần làm' sang 'Đang thực hiện'         |
      | 2026-01-01 10:15:00   | Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'    |
      | 2026-01-01 10:00:00   | Admin User đã tạo thẻ 'Thiết kế giao diện Đăng nhập'                                          |

