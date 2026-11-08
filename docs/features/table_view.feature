Feature: Giao diện Table View hiển thị danh sách thẻ
  Để xem và quản lý thẻ công việc dưới dạng bảng dữ liệu
  Với tư cách là người dùng
  Tôi muốn có một giao diện dạng bảng để hiển thị các thẻ

  Scenario: Chuyển đổi sang Table View và hiển thị dữ liệu thẻ
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    When Người dùng chọn tùy chọn "Table View"
    Then Giao diện chuyển sang chế độ bảng
    And Tất cả các thẻ trong bảng được hiển thị dưới dạng hàng dữ liệu
    And Các cột mặc định như "Tên thẻ", "List", "Người được gán", "Hạn chót" được hiển thị

  Scenario: Hiển thị đúng thông tin của thẻ trong các cột
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ "Thiết kế UI đăng nhập" với các thông tin:
      | Thuộc tính       | Giá trị                  |
      | Tiêu đề          | Thiết kế UI đăng nhập    |
      | List             | Cần làm                  |
      | Người được gán   | Nguyễn Văn A             |
      | Hạn chót         | 31/12/2026 17:00         |
    Then Hàng của thẻ "Thiết kế UI đăng nhập" hiển thị các giá trị đúng trong từng cột tương ứng

  # --- Tình huống biên ---
  Scenario: Hiển thị Table View khi Board không có thẻ nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Board "Dự án FlowBoard" không có bất kỳ thẻ nào
    When Người dùng truy cập Table View
    Then Bảng dữ liệu thẻ hiển thị thông báo "Không có thẻ nào để hiển thị"
    And Không có hàng dữ liệu thẻ nào xuất hiện

  Scenario: Hiển thị thẻ với các trường tùy chọn bị thiếu
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ "Thẻ thiếu thông tin" không có người được gán và không có hạn chót
    When Người dùng xem Table View
    Then Hàng của thẻ "Thẻ thiếu thông tin" hiển thị cột "Người được gán" là "(Trống)" hoặc tương đương
    And Hàng của thẻ "Thẻ thiếu thông tin" hiển thị cột "Hạn chót" là "(Trống)" hoặc tương đương

  Scenario: Hiển thị thẻ có tiêu đề quá dài
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ với tiêu đề "Đây là một tiêu đề thẻ rất rất dài để kiểm tra cách giao diện Table View xử lý khi nội dung vượt quá chiều rộng của cột"
    When Người dùng xem Table View
    Then Tiêu đề thẻ được hiển thị dưới dạng rút gọn (ví dụ: "Đây là một tiêu đề..."), có tooltip hiển thị toàn bộ
    And Chiều rộng cột được tự động điều chỉnh hoặc cuộn ngang xuất hiện