Feature: Sửa thông tin thẻ trực tiếp tại ô (Inline Edit)
  Để tiết kiệm thao tác click mở Modal chi tiết
  Với tư cách là một người dùng
  Tôi muốn chỉnh sửa nhanh tiêu đề của thẻ trực tiếp bên ngoài bảng Kanban

  Scenario: Kích hoạt chế độ sửa tiêu đề thẻ bằng double click
    Given Người dùng đang xem thẻ "Thiết kế giao diện Đăng nhập" trên bảng Kanban
    When Người dùng double click vào tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    Then Tiêu đề thẻ "Thiết kế giao diện Đăng nhập" chuyển thành ô textbox có thể chỉnh sửa
    And Con trỏ chuột tự động focus vào ô textbox

  Scenario: Kích hoạt chế độ sửa tiêu đề thẻ bằng biểu tượng bút chì
    Given Người dùng đang xem thẻ "Thiết kế giao diện Đăng nhập" trên bảng Kanban
    And Biểu tượng chỉnh sửa (bút chì) hiển thị khi di chuột qua thẻ
    When Người dùng click vào biểu tượng bút chì trên thẻ "Thiết kế giao diện Đăng nhập"
    Then Tiêu đề thẻ "Thiết kế giao diện Đăng nhập" chuyển thành ô textbox có thể chỉnh sửa
    And Con trỏ chuột tự động focus vào ô textbox

  Scenario: Lưu tiêu đề thẻ mới bằng cách nhấn Enter
    Given Người dùng đang ở chế độ chỉnh sửa tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    And Ô textbox đang hiển thị tiêu đề cũ
    When Người dùng nhập "Thiết kế UI đăng nhập" vào ô textbox
    And Nhấn phím Enter
    Then Tiêu đề thẻ được cập nhật thành "Thiết kế UI đăng nhập"
    And Ô textbox biến mất, tiêu đề thẻ hiển thị bình thường
    And Hệ thống gọi API để lưu tên mới

  Scenario: Lưu tiêu đề thẻ mới bằng cách click chuột ra ngoài
    Given Người dùng đang ở chế độ chỉnh sửa tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    And Ô textbox đang hiển thị tiêu đề cũ
    When Người dùng nhập "Thiết kế UI đăng nhập" vào ô textbox
    And Click chuột ra ngoài vùng ô textbox
    Then Tiêu đề thẻ được cập nhật thành "Thiết kế UI đăng nhập"
    And Ô textbox biến mất, tiêu đề thẻ hiển thị bình thường
    And Hệ thống gọi API để lưu tên mới

  Scenario: Không lưu khi nhấn Esc
    Given Người dùng đang ở chế độ chỉnh sửa tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng nhập "Tiêu đề nháp" vào ô textbox
    And Nhấn phím Esc
    Then Tiêu đề thẻ vẫn là "Thiết kế giao diện Đăng nhập" (không thay đổi)
    And Ô textbox biến mất, tiêu đề thẻ hiển thị bình thường
    And Hệ thống không gọi API để lưu tên mới

  Scenario: Thất bại khi tiêu đề thẻ mới để trống
    Given Người dùng đang ở chế độ chỉnh sửa tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng xóa hết nội dung trong ô textbox (để trống)
    And Nhấn phím Enter hoặc click chuột ra ngoài
    Then Hệ thống hiển thị thông báo lỗi "Tiêu đề thẻ không được để trống"
    And Tiêu đề thẻ vẫn là "Thiết kế giao diện Đăng nhập"
    And Ô textbox vẫn còn hiển thị, chờ người dùng nhập lại

  Scenario: Thất bại khi tiêu đề thẻ mới chỉ chứa khoảng trắng
    Given Người dùng đang ở chế độ chỉnh sửa tiêu đề thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng nhập "   " (chỉ khoảng trắng) vào ô textbox
    And Nhấn phím Enter hoặc click chuột ra ngoài
    Then Hệ thống hiển thị thông báo lỗi "Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng"
    And Tiêu đề thẻ vẫn là "Thiết kế giao diện Đăng nhập"
    And Ô textbox vẫn còn hiển thị, chờ người dùng nhập lại

