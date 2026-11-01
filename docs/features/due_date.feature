Feature: Đặt Hạn chót (Due date) cho thẻ
  Để đảm bảo task được hoàn thành đúng kế hoạch
  Với tư cách là một người theo dõi công việc
  Tôi muốn thiết lập thời hạn cho thẻ

  Scenario: Đặt hạn chót cho thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Ngày hết hạn"
    And Chọn ngày "30/12/2026" và giờ "17:00" từ Date/Time Picker
    And Nhấn "Lưu"
    Then Hạn chót "30/12/2026 17:00" được đặt cho thẻ "Thiết kế giao diện Đăng nhập"
    And Hạn chót hiển thị trên mặt trước của thẻ ở bảng Kanban

  Scenario: Thay đổi hạn chót của thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" có hạn chót là "30/12/2026 17:00"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Ngày hết hạn"
    And Thay đổi ngày thành "31/12/2026" và giờ thành "10:00"
    And Nhấn "Lưu"
    Then Hạn chót của thẻ được cập nhật thành "31/12/2026 10:00"

  Scenario: Xóa hạn chót khỏi thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" có hạn chót là "31/12/2026 10:00"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Ngày hết hạn"
    And Chọn "Xóa ngày hết hạn"
    Then Hạn chót không còn được đặt cho thẻ "Thiết kế giao diện Đăng nhập"

  Scenario: Thẻ quá hạn hiển thị màu cảnh báo
    Given Thẻ "Thiết kế giao diện Đăng nhập" có hạn chót là "Hôm qua 17:00"
    And Thẻ "Thiết kế giao diện Đăng nhập" đang nằm trong cột "Đang thực hiện" (chưa phải cột "Done")
    When Người dùng xem bảng Kanban
    Then Thẻ "Thiết kế giao diện Đăng nhập" hiển thị với màu cảnh báo (ví dụ: nền đỏ hoặc viền đỏ)

  Scenario: Thẻ đã hoàn thành (trong cột Done) không hiển thị màu cảnh báo dù quá hạn
    Given Thẻ "Thiết kế giao diện Đăng nhập" có hạn chót là "Hôm qua 17:00"
    And Thẻ "Thiết kế giao diện Đăng nhập" đang nằm trong cột "Done"
    When Người dùng xem bảng Kanban
    Then Thẻ "Thiết kế giao diện Đăng nhập" không hiển thị màu cảnh báo

