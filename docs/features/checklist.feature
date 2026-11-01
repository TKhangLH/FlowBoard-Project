Feature: Quản lý Danh sách kiểm tra (Checklist) trong thẻ
  Để chia nhỏ và theo dõi tiến độ các hạng mục phụ
  Với tư cách là một người thực hiện công việc
  Tôi muốn tạo danh sách kiểm tra bên trong thẻ

  Scenario: Tạo một Checklist mới trong thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng chọn tùy chọn "Thêm Checklist"
    And Nhập tiêu đề Checklist là "Thiết kế UI"
    And Nhấn "Thêm"
    Then Một Checklist mới có tiêu đề "Thiết kế UI" được tạo trong thẻ

  Scenario: Thêm các mục vào Checklist
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Checklist "Thiết kế UI" đã tồn tại trong thẻ
    When Người dùng nhập mục "Vẽ wireframe" vào Checklist "Thiết kế UI"
    And Nhấn Enter
    And Nhập mục "Tạo mockup" vào Checklist "Thiết kế UI"
    And Nhấn Enter
    Then Các mục "Vẽ wireframe" và "Tạo mockup" được thêm vào Checklist "Thiết kế UI"

  Scenario: Tích chọn hoàn thành một mục trong Checklist
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Checklist "Thiết kế UI" có các mục: "Vẽ wireframe", "Tạo mockup"
    When Người dùng tích chọn mục "Vẽ wireframe"
    Then Mục "Vẽ wireframe" được đánh dấu là hoàn thành

  Scenario: Bỏ tích chọn một mục trong Checklist
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Checklist "Thiết kế UI" có mục "Vẽ wireframe" đã được tích chọn
    When Người dùng bỏ tích chọn mục "Vẽ wireframe"
    Then Mục "Vẽ wireframe" được đánh dấu là chưa hoàn thành

  Scenario: Thanh tiến độ hiển thị đúng phần trăm hoàn thành
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Checklist "Thiết kế UI" có 4 mục
    And 2 trong số 4 mục đã được tích chọn hoàn thành
    Then Thanh tiến độ của Checklist "Thiết kế UI" hiển thị "50%"

  Scenario: Tạo nhiều Checklist trong một thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng tạo Checklist "Thiết kế UI"
    And Người dùng tạo Checklist "Phát triển Backend"
    Then Hai Checklist "Thiết kế UI" và "Phát triển Backend" được hiển thị trong thẻ

