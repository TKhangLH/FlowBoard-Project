Feature: Trung tâm thông báo Realtime trong ứng dụng
  Để người dùng nhận thông báo tức thời ngay trong ứng dụng khi có hoạt động liên quan đến mình
  Với tư cách là một người dùng FlowBoard
  Tôi muốn nhận thông báo tức thời ngay trong ứng dụng khi có hoạt động liên quan đến mình
  Và xem lại danh sách thông báo chưa đọc, để phản hồi công việc kịp thời mà không cần kiểm tra email liên tục.

  Scenario: Tạo thông báo khi người dùng được gán vào thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" chưa có người được gán
    When "Admin User" gán "Member User" vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Một thông báo trong ứng dụng được tạo cho "Member User"
    And Thông báo có nội dung: "Admin User đã gán bạn vào thẻ 'Thiết kế giao diện Đăng nhập'"
    And Thông báo này được đánh dấu là chưa đọc

  Scenario: Tạo thông báo khi có bình luận mới trên thẻ mà người dùng được gán
    Given Thẻ "Thiết kế giao diện Đăng nhập" được gán cho "Member User"
    When "Admin User" bình luận "Bạn đã xem qua phần mô tả mới chưa?" vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Một thông báo trong ứng dụng được tạo cho "Member User"
    And Thông báo có nội dung: "Admin User đã bình luận trên thẻ 'Thiết kế giao diện Đăng nhập': Bạn đã xem qua phần mô tả mới chưa?"
    And Thông báo này được đánh dấu là chưa đọc

  Scenario: Tạo thông báo khi có @mention trong bình luận
    Given Người dùng "Trần Thị B" là thành viên của Board "Dự án FlowBoard"
    When "Member User" bình luận "Cần @Trần Thị B kiểm tra lại phần này." vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Một thông báo trong ứng dụng được tạo cho "Trần Thị B"
    And Thông báo có nội dung: "Member User đã nhắc đến bạn trong thẻ 'Thiết kế giao diện Đăng nhập': Cần Trần Thị B kiểm tra lại phần này."
    And Thông báo này được đánh dấu là chưa đọc

  Scenario: Tạo thông báo khi người dùng được mời vào Board/Workspace
    Given Người dùng "new_member@example.com" được mời vào Board "Dự án FlowBoard"
    When "Admin User" gửi lời mời đến "new_member@example.com"
    Then Một thông báo trong ứng dụng được tạo cho "new_member@example.com" (sau khi đăng ký/đăng nhập)
    And Thông báo có nội dung: "Admin User đã mời bạn tham gia Board 'Dự án FlowBoard'"
    And Thông báo này được đánh dấu là chưa đọc

  Scenario: Tạo thông báo khi thẻ sắp đến hạn chót
    Given Thẻ "Thiết kế giao diện Đăng nhập" có hạn chót là "Ngày mai"
    And "Member User" được gán vào thẻ "Thiết kế giao diện Đăng nhập"
    When Hệ thống chạy tác vụ kiểm tra hạn chót
    Then Một thông báo trong ứng dụng được tạo cho "Member User"
    And Thông báo có nội dung: "Thẻ 'Thiết kế giao diện Đăng nhập' sắp đến hạn chót vào ngày mai."
    And Thông báo này được đánh dấu là chưa đọc
    And Một email thông báo cũng được gửi đến "Member User" (nếu cài đặt cho phép)

  Scenario: API lấy danh sách thông báo có phân trang và đánh dấu đã đọc
    Given Người dùng "Member User" có nhiều thông báo chưa đọc và đã đọc
    When "Member User" gọi API để lấy danh sách thông báo, có tham số phân trang (ví dụ: limit, offset)
    Then API trả về danh sách thông báo theo phân trang
    And Danh sách bao gồm trạng thái đã đọc/chưa đọc của từng thông báo
    When "Member User" gọi API để đánh dấu một thông báo là đã đọc
    Then Trạng thái của thông báo đó được cập nhật thành đã đọc trong cơ sở dữ liệu

  Scenario: Giao diện hiển thị biểu tượng chuông và badge số lượng chưa đọc
    Given Người dùng "Member User" đang đăng nhập và có 3 thông báo chưa đọc
    When "Member User" xem trang chủ FlowBoard
    Then Biểu tượng chuông thông báo trên Header hiển thị với badge số "3"
    When "Member User" bấm vào biểu tượng chuông
    Then Một pop-up hiển thị danh sách các thông báo mới nhất
    And Các thông báo chưa đọc được làm nổi bật

  Scenario: Pop-up thông báo nhanh và danh sách đầy đủ
    Given Người dùng "Member User" có pop-up thông báo nhanh đang hiển thị
    When "Member User" bấm vào "Xem tất cả thông báo" trong pop-up
    Then Người dùng được chuyển hướng đến trang "Trung tâm thông báo"
    And Trang "Trung tâm thông báo" hiển thị danh sách đầy đủ các thông báo với các tùy chọn lọc (chưa đọc/đã đọc)

  Scenario: Không gửi thông báo cho người thực hiện hành động
    Given Thẻ "Thiết kế giao diện Đăng nhập" được gán cho "Member User"
    When "Member User" tự bình luận "Mình sẽ bắt đầu làm phần này." vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Không có thông báo trong ứng dụng nào được tạo cho "Member User"
