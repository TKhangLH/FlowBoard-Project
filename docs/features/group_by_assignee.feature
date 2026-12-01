# Các kịch bản giao diện dưới đây là đề xuất. API danh sách thẻ đã hỗ trợ groupBy=assignee.
@planned
Feature: Gom nhóm thẻ theo Thành viên phụ trách
  Để xem công việc của từng thành viên
  Với tư cách là người quản lý hoặc thành viên nhóm
  Tôi muốn có thể gom nhóm các thẻ theo người được gán

  Scenario: Hiển thị các thẻ được gom nhóm theo Thành viên phụ trách
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ có thành viên phụ trách:
      | Thẻ                 | Người được gán |
      | Thẻ Thiết kế        | Nguyễn Văn A   |
      | Thẻ Phát triển API | Trần Thị B     |
      | Thẻ Viết Test       | Nguyễn Văn A   |
      | Thẻ Đánh giá        | Không có       |
    When Người dùng chọn tùy chọn "Gom nhóm theo Thành viên phụ trách"
    Then Các thẻ được hiển thị gom nhóm dưới tiêu đề của từng thành viên và nhóm "Không có người được gán":
      | Nhóm người được gán | Thẻ                 |
      | Nguyễn Văn A        | Thẻ Thiết kế        |
      |                     | Thẻ Viết Test       |
      | Trần Thị B          | Thẻ Phát triển API |
      | Không có người được gán | Thẻ Đánh giá        |

  Scenario: Cập nhật thông tin người được gán ảnh hưởng đến nhóm
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View" được gom nhóm theo Thành viên phụ trách
    And Thẻ "Thẻ Viết Test" đang nằm trong nhóm "Nguyễn Văn A"
    When Người dùng bỏ gán "Nguyễn Văn A" khỏi thẻ "Thẻ Viết Test"
    Then Thẻ "Thẻ Viết Test" di chuyển từ nhóm "Nguyễn Văn A" sang nhóm "Không có người được gán"

  # --- Tình huống biên ---
  Scenario: Gom nhóm khi không có thẻ nào được gán cho bất kỳ ai
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Tất cả các thẻ trên Board đều không có người được gán
    When Người dùng chọn tùy chọn "Gom nhóm theo Thành viên phụ trách"
    Then Tất cả các thẻ đều hiển thị trong nhóm "Không có người được gán"
    And Không có nhóm người được gán cụ thể nào xuất hiện

  Scenario: Thẻ của thành viên đã bị xóa hiển thị trong nhóm "Không có người được gán"
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Thẻ "Thẻ của thành viên đã xóa" đã được gán cho một thành viên "Người dùng đã xóa"
    And "Người dùng đã xóa" không còn là thành viên của Board
    When Người dùng chọn tùy chọn "Gom nhóm theo Thành viên phụ trách"
    Then Thẻ "Thẻ của thành viên đã xóa" hiển thị trong nhóm "Không có người được gán"
    And Không có nhóm nào mang tên "Người dùng đã xóa"