Feature: Gán thành viên (Assignees) phụ trách thẻ
  Để mọi người biết rõ ai đang làm công việc nào
  Với tư cách là một quản lý hoặc thành viên nhóm
  Tôi muốn chỉ định người chịu trách nhiệm vào thẻ

  Scenario: Gán một thành viên vào thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Danh sách thành viên của Board "Dự án FlowBoard" bao gồm "Nguyễn Văn A"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thành viên"
    And Chọn "Nguyễn Văn A" từ danh sách
    Then "Nguyễn Văn A" được gán vào thẻ "Thiết kế giao diện Đăng nhập"
    And Avatar của "Nguyễn Văn A" hiển thị trên thẻ ở giao diện Kanban

  Scenario: Gán nhiều thành viên vào thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Danh sách thành viên của Board "Dự án FlowBoard" bao gồm "Nguyễn Văn A", "Trần Thị B"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thành viên"
    And Chọn "Nguyễn Văn A"
    And Chọn "Trần Thị B"
    Then Cả "Nguyễn Văn A" và "Trần Thị B" được gán vào thẻ "Thiết kế giao diện Đăng nhập"
    And Avatar của cả hai thành viên hiển thị trên thẻ ở giao diện Kanban

  Scenario: Bỏ gán một thành viên khỏi thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Thẻ đã được gán cho "Nguyễn Văn A"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thành viên"
    And Bỏ chọn "Nguyễn Văn A"
    Then "Nguyễn Văn A" không còn được gán vào thẻ "Thiết kế giao diện Đăng nhập"
    And Avatar của "Nguyễn Văn A" không còn hiển thị trên thẻ ở giao diện Kanban

  Scenario: Chỉ hiển thị thành viên của Board trong danh sách gán
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Board "Dự án FlowBoard" có thành viên "Nguyễn Văn A", "Trần Thị B"
    And Người dùng "Lê Văn C" không phải là thành viên của "Dự án FlowBoard"
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thành viên"
    Then Danh sách thành viên để gán chỉ bao gồm "Nguyễn Văn A", "Trần Thị B"
    And "Lê Văn C" không xuất hiện trong danh sách

