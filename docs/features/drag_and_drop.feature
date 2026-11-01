Feature: Kéo-thả (Drag & Drop) thẻ giữa các cột
  Để dễ dàng cập nhật tiến trình và thứ tự ưu tiên
  Với tư cách là một thành viên của Board
  Tôi muốn kéo và thả thẻ công việc giữa các List hoặc thay đổi vị trí trong cùng một List

  Scenario: Kéo thả thẻ từ một List sang một List khác
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    And Cột "Cần làm" chứa thẻ "Thiết kế giao diện Đăng nhập"
    And Cột "Đang thực hiện" đang trống
    When Người dùng kéo thẻ "Thiết kế giao diện Đăng nhập" từ cột "Cần làm"
    And Thả thẻ đó vào cột "Đang thực hiện"
    Then Thẻ "Thiết kế giao diện Đăng nhập" xuất hiện trong cột "Đang thực hiện"
    And Thẻ "Thiết kế giao diện Đăng nhập" không còn trong cột "Cần làm"

  Scenario: Thay đổi vị trí của thẻ trong cùng một List
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    And Cột "Cần làm" chứa các thẻ theo thứ tự: "Thiết kế giao diện Đăng nhập", "Viết API Đăng ký"
    When Người dùng kéo thẻ "Viết API Đăng ký"
    And Thả thẻ đó lên trên thẻ "Thiết kế giao diện Đăng nhập" trong cùng cột "Cần làm"
    Then Các thẻ trong cột "Cần làm" có thứ tự mới là: "Viết API Đăng ký", "Thiết kế giao diện Đăng nhập"

  Scenario: Hiển thị hiệu ứng hình ảnh khi kéo thẻ
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    And Cột "Cần làm" chứa thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng bắt đầu kéo thẻ "Thiết kế giao diện Đăng nhập"
    Then Hệ thống hiển thị hiệu ứng hình ảnh (placeholder/highlight) cho biết vị trí thẻ sẽ được thả xuống

