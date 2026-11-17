Feature: Gom nhóm thẻ theo Cột (List)
  Để tổ chức và xem công việc theo từng giai đoạn
  Với tư cách là người dùng
  Tôi muốn có thể gom nhóm các thẻ theo cột (List) trong các view

  Scenario: Hiển thị các thẻ được gom nhóm theo từng List trong Table View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Board có các List "Cần làm", "Đang thực hiện", "Hoàn thành"
    And Thẻ "Thiết kế UI" thuộc "Cần làm"
    And Thẻ "Phát triển API" thuộc "Đang thực hiện"
    When Người dùng chọn tùy chọn "Gom nhóm theo List"
    Then Các thẻ được hiển thị gom nhóm dưới tiêu đề của từng List:
      | Cột             | Thẻ               |
      | Cần làm         | Thiết kế UI       |
      | Đang thực hiện  | Phát triển API   |

  Scenario: Hiển thị các thẻ được gom nhóm theo từng List trong List View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "List View"
    And Board có các List "Cần làm", "Đang thực hiện"
    And Thẻ "Viết test" thuộc "Cần làm"
    And Thẻ "Triển khai" thuộc "Đang thực hiện"
    When Người dùng chọn tùy chọn "Gom nhóm theo List"
    Then Các thẻ được hiển thị gom nhóm dưới tiêu đề của từng List:
      | Cột             | Thẻ               |
      | Cần làm         | Viết test         |
      | Đang thực hiện  | Triển khai        |

  # --- Tình huống biên ---
  Scenario: Gom nhóm khi Board không có List nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Board "Dự án FlowBoard" không có bất kỳ List nào
    When Người dùng chọn tùy chọn "Gom nhóm theo List"
    Then Hệ thống hiển thị thông báo "Board này chưa có danh sách nào để gom nhóm"
    And Không có thẻ nào được hiển thị gom nhóm

  Scenario: Gom nhóm khi một List rỗng
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Board có các List "Cần làm" (chứa thẻ) và "Đang thực hiện" (rỗng)
    And Thẻ "Thiết kế UI" thuộc "Cần làm"
    When Người dùng chọn tùy chọn "Gom nhóm theo List"
    Then Các thẻ được hiển thị gom nhóm dưới tiêu đề của từng List:
      | Cột             | Thẻ               |
      | Cần làm         | Thiết kế UI       |
      | Đang thực hiện  | (Trống)           |
    And Nhóm "Đang thực hiện" hiển thị trạng thái "Không có thẻ"