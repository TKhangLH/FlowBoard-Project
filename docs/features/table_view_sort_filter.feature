Feature: Sắp xếp (Sort) và Lọc (Filter) dữ liệu trong bảng Table View
  Để tìm kiếm và tổ chức thẻ công việc hiệu quả
  Với tư cách là người dùng
  Tôi muốn có thể sắp xếp và lọc các thẻ trong Table View

  Scenario: Sắp xếp thẻ theo hạn chót tăng dần
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ có hạn chót khác nhau: "Thẻ A" (31/12), "Thẻ B" (29/12), "Thẻ C" (30/12)
    When Người dùng nhấp vào tiêu đề cột "Hạn chót" để sắp xếp tăng dần
    Then Các thẻ được sắp xếp theo thứ tự: "Thẻ B", "Thẻ C", "Thẻ A"

  Scenario: Sắp xếp thẻ theo tiêu đề giảm dần
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ có tiêu đề: "Task C", "Task A", "Task B"
    When Người dùng nhấp vào tiêu đề cột "Tiêu đề thẻ" để sắp xếp giảm dần
    Then Các thẻ được sắp xếp theo thứ tự: "Task C", "Task B", "Task A"

  Scenario: Lọc thẻ theo thành viên được gán
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ được gán cho "Nguyễn Văn A" và "Trần Thị B"
    When Người dùng áp dụng bộ lọc "Người được gán" và chọn "Nguyễn Văn A"
    Then Chỉ các thẻ được gán cho "Nguyễn Văn A" hiển thị trong Table View

  Scenario: Lọc thẻ theo trạng thái (List)
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ nằm trong các List "Cần làm" và "Đang thực hiện"
    When Người dùng áp dụng bộ lọc "List" và chọn "Cần làm"
    Then Chỉ các thẻ nằm trong List "Cần làm" hiển thị trong Table View

  Scenario: Kết hợp nhiều bộ lọc
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có các thẻ:
      | Tiêu đề     | List            | Người được gán | Hạn chót   |
      | Task 1      | Cần làm         | Nguyễn Văn A   | 01/01/2027 |
      | Task 2      | Đang thực hiện  | Nguyễn Văn A   | 02/01/2027 |
      | Task 3      | Cần làm         | Trần Thị B     | 03/01/2027 |
    When Người dùng áp dụng bộ lọc "Người được gán" là "Nguyễn Văn A"
    And Áp dụng bộ lọc "List" là "Cần làm"
    Then Chỉ thẻ "Task 1" hiển thị trong Table View

  # --- Tình huống biên ---
  Scenario: Sắp xếp khi tất cả giá trị trong cột giống nhau
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ "Thẻ X", "Thẻ Y", "Thẻ Z" đều không có hạn chót
    When Người dùng nhấp vào tiêu đề cột "Hạn chót" để sắp xếp
    Then Thứ tự của các thẻ không thay đổi (hoặc theo một tiêu chí phụ mặc định, ví dụ: thứ tự tạo)

  Scenario: Lọc không tìm thấy kết quả nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có nhiều thẻ trên bảng
    When Người dùng áp dụng bộ lọc "Người được gán" với tên "Người không tồn tại"
    Then Bảng dữ liệu hiển thị thông báo "Không tìm thấy thẻ nào phù hợp với bộ lọc"
    And Không có thẻ nào được hiển thị

  Scenario: Lọc thẻ không có người được gán
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có thẻ "Thẻ không người gán" không được gán cho bất kỳ ai
    When Người dùng áp dụng bộ lọc "Người được gán" và chọn tùy chọn "Không có người được gán"
    Then Chỉ thẻ "Thẻ không người gán" hiển thị trong Table View

  Scenario: Xử lý lỗi hệ thống khi thực hiện sắp xếp
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Hệ thống gặp lỗi khi sắp xếp dữ liệu (ví dụ: API trả về lỗi 500)
    When Người dùng nhấp vào tiêu đề cột "Tiêu đề thẻ" để sắp xếp
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau."
    And Thứ tự thẻ không thay đổi