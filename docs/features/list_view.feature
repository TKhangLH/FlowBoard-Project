Feature: Giao diện List View hiển thị danh sách thẻ
  Để xem các thẻ công việc dưới dạng danh sách đơn giản
  Với tư cách là người dùng
  Tôi muốn có một giao diện dạng danh sách để hiển thị các thẻ

  Scenario: Chuyển đổi sang List View và hiển thị dữ liệu thẻ
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    When Người dùng chọn tùy chọn "List View"
    Then Giao diện chuyển sang chế độ danh sách
    And Tất cả các thẻ trong bảng được hiển thị dưới dạng danh sách có thể cuộn
    And Mỗi mục danh sách hiển thị tiêu đề thẻ, và có thể bao gồm người được gán, hạn chót (tóm tắt)

  Scenario: Hiển thị đúng thông tin của thẻ trong List View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "List View"
    And Có một thẻ "Viết tài liệu API" với các thông tin:
      | Thuộc tính       | Giá trị                   |
      | Tiêu đề          | Viết tài liệu API         |
      | Người được gán   | Trần Thị B                |
      | Hạn chót         | 15/01/2027                |
    Then Mục danh sách cho thẻ "Viết tài liệu API" hiển thị tiêu đề, tên "Trần Thị B" và hạn chót "15/01/2027"

  Scenario: Duy trì thứ tự thẻ trong List View theo Fractional Indexing
    Given Người dùng đã sắp xếp lại các thẻ trong Kanban View
    And Các thẻ trong một List có thứ tự: "Thẻ X", "Thẻ Y", "Thẻ Z"
    When Người dùng chuyển sang List View
    Then Các thẻ vẫn hiển thị theo thứ tự "Thẻ X", "Thẻ Y", "Thẻ Z"

  # --- Tình huống biên ---
  Scenario: Hiển thị List View khi Board không có thẻ nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "List View"
    And Board "Dự án FlowBoard" không có bất kỳ thẻ nào
    When Người dùng truy cập List View
    Then Danh sách thẻ hiển thị thông báo "Không có thẻ nào để hiển thị"
    And Không có mục thẻ nào xuất hiện

  Scenario: Hiển thị thẻ có tiêu đề rất dài trong List View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "List View"
    And Có một thẻ với tiêu đề "Tiêu đề của thẻ này rất rất rất dài và nó sẽ tràn ra khỏi khung hiển thị của một mục trong List View cần được xử lý"
    When Người dùng xem List View
    Then Tiêu đề thẻ được hiển thị rút gọn (ví dụ: với dấu '...')
    And Toàn bộ tiêu đề có thể được xem qua tooltip hoặc khi mở chi tiết thẻ