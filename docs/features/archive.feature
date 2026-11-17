Feature: Lưu trữ (Archive) thẻ và danh sách
  Để loại bỏ các mục không còn cần thiết khỏi tầm nhìn nhưng vẫn giữ lại dữ liệu
  Với tư cách là người dùng
  Tôi muốn có thể lưu trữ thẻ và danh sách

  Scenario: Lưu trữ một thẻ
    Given Người dùng đang xem thẻ "Thiết kế giao diện Đăng nhập" trong List "Cần làm"
    When Người dùng chọn tùy chọn "Lưu trữ thẻ" từ menu ngữ cảnh của thẻ
    Then Thẻ "Thiết kế giao diện Đăng nhập" không còn hiển thị trong List "Cần làm" trên bảng
    And Thẻ được chuyển vào trạng thái "đã lưu trữ" (archived)

  Scenario: Khôi phục một thẻ đã lưu trữ
    Given Người dùng đã lưu trữ thẻ "Thiết kế giao diện Đăng nhập"
    And Người dùng đang xem danh sách các thẻ đã lưu trữ
    When Người dùng chọn tùy chọn "Khôi phục thẻ" cho thẻ "Thiết kế giao diện Đăng nhập"
    Then Thẻ "Thiết kế giao diện Đăng nhập" hiển thị lại trong List ban đầu (hoặc List mặc định) trên bảng
    And Thẻ được chuyển ra khỏi trạng thái "đã lưu trữ"

  Scenario: Lưu trữ một danh sách (List)
    Given Người dùng đang xem List "Cần làm" chứa các thẻ
    When Người dùng chọn tùy chọn "Lưu trữ List" từ menu ngữ cảnh của List
    Then List "Cần làm" không còn hiển thị trên bảng
    And Tất cả các thẻ bên trong List "Cần làm" cũng được lưu trữ theo
    And List được chuyển vào trạng thái "đã lưu trữ"

  Scenario: Khôi phục một danh sách đã lưu trữ
    Given Người dùng đã lưu trữ List "Cần làm" chứa các thẻ "Thẻ A" và "Thẻ B"
    And Người dùng đang xem danh sách các List đã lưu trữ
    When Người dùng chọn tùy chọn "Khôi phục List" cho List "Cần làm"
    Then List "Cần làm" hiển thị lại trên bảng
    And Tất cả các thẻ "Thẻ A", "Thẻ B" bên trong List cũng được khôi phục và hiển thị lại

  Scenario: Các thẻ đã lưu trữ không xuất hiện trong các View khác (Table, List, Calendar)
    Given Thẻ "Thẻ đã lưu trữ" đã được lưu trữ
    When Người dùng xem bảng ở chế độ Kanban, Table View, List View hoặc Calendar View
    Then Thẻ "Thẻ đã lưu trữ" không hiển thị trong bất kỳ view nào trừ khi xem mục đã lưu trữ

  # --- Tình huống biên ---
  Scenario: Lưu trữ một danh sách rỗng
    Given Người dùng đang xem List "List rỗng" và List này không chứa bất kỳ thẻ nào
    When Người dùng chọn tùy chọn "Lưu trữ List" từ menu ngữ cảnh của List "List rỗng"
    Then List "List rỗng" không còn hiển thị trên bảng
    And List được chuyển vào trạng thái "đã lưu trữ"

  Scenario: Khôi phục thẻ vào List không còn tồn tại
    Given Người dùng đã lưu trữ thẻ "Thẻ bị mồ côi"
    And List "List ban đầu" của thẻ đã bị xóa vĩnh viễn
    When Người dùng chọn tùy chọn "Khôi phục thẻ" cho thẻ "Thẻ bị mồ côi"
    Then Hệ thống hiển thị thông báo lỗi "Không thể khôi phục thẻ. List ban đầu không còn tồn tại."
    And Thẻ "Thẻ bị mồ côi" vẫn ở trạng thái đã lưu trữ (hoặc được khôi phục vào List mặc định nếu có)

  Scenario: Xử lý lỗi hệ thống khi lưu trữ/khôi phục
    Given Người dùng đang xem thẻ "Thẻ bị lỗi"
    And Hệ thống gặp lỗi khi thực hiện thao tác lưu trữ (ví dụ: API trả về lỗi 500)
    When Người dùng chọn tùy chọn "Lưu trữ thẻ" cho thẻ "Thẻ bị lỗi"
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau."
    And Thẻ "Thẻ bị lỗi" vẫn hiển thị trên bảng và không được lưu trữ

  Scenario: Người dùng không có quyền lưu trữ thẻ/danh sách
    Given Người dùng "Observer User" đang đăng nhập
    And "Observer User" chỉ có quyền xem trên Board "Dự án FlowBoard"
    When "Observer User" cố gắng chọn tùy chọn "Lưu trữ thẻ" cho một thẻ
    Then Tùy chọn "Lưu trữ thẻ" không hiển thị hoặc bị vô hiệu hóa
    When "Observer User" cố gắng chọn tùy chọn "Lưu trữ List" cho một List
    Then Tùy chọn "Lưu trữ List" không hiển thị hoặc bị vô hiệu hóa