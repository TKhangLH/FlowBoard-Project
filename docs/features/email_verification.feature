Feature: Xác minh Email người dùng
  Để đảm bảo tính xác thực của tài khoản và nhận các thông báo quan trọng
  Với tư cách là một người dùng FlowBoard
  Tôi muốn xác minh địa chỉ email của mình qua liên kết xác minh

  Scenario: Hiển thị banner nhắc xác minh cho tài khoản chưa xác minh
    Given Người dùng "Nguyễn Văn A" đã đăng nhập với email "nguyenvana@example.com"
    And Tài khoản "Nguyễn Văn A" chưa được xác minh email
    When Người dùng xem trang làm việc
    Then Hệ thống hiển thị banner nhắc nhở: "Email của bạn chưa được xác minh. Vui lòng kiểm tra hộp thư để kích hoạt tài khoản."
    And Nút "Gửi lại email xác minh" được hiển thị trên banner

  Scenario: Banner nhắc nhở tự động ẩn khi tài khoản đã xác minh
    Given Người dùng "Nguyễn Văn A" đã đăng nhập với email "nguyenvana@example.com"
    And Tài khoản "Nguyễn Văn A" đã được xác minh email
    When Người dùng xem trang làm việc
    Then Banner nhắc nhở xác minh email không hiển thị

  Scenario: Yêu cầu gửi lại email xác minh thành công kèm cơ chế đếm ngược
    Given Người dùng "Nguyễn Văn A" đang thấy banner nhắc xác minh email
    When Người dùng nhấn nút "Gửi lại email xác minh"
    Then Hệ thống gửi yêu cầu gửi lại email xác minh đến máy chủ
    And Hệ thống hiển thị thông báo: "Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn."
    And Nút "Gửi lại email xác minh" bị vô hiệu hóa và hiển thị đếm ngược 60 giây

  Scenario: Tự động xác minh thành công khi truy cập liên kết hợp lệ từ email
    Given Người dùng nhận được liên kết xác minh có token hợp lệ
    When Người dùng truy cập trang "/verify-email" với token này
    Then Hệ thống tự động gửi yêu cầu xác minh đến máy chủ
    And Hệ thống hiển thị thông báo: "Xác minh email thành công!"
    And Trạng thái xác minh email của tài khoản được cập nhật thành đã xác minh
    And Nút "Vào bảng làm việc" được hiển thị

  Scenario: Xác minh thất bại do token hết hạn quá 10 phút hoặc không hợp lệ
    Given Người dùng có liên kết xác minh chứa token đã hết hạn hoặc không hợp lệ
    When Người dùng truy cập trang "/verify-email" với token này
    Then Hệ thống hiển thị thông báo lỗi: "Token xác minh email không hợp lệ hoặc đã hết hạn."
    And Nút "Gửi lại liên kết mới" được hiển thị để người dùng yêu cầu liên kết mới

  # --- Tình huống biên ---
  Scenario: Truy cập trang xác minh nhưng thiếu mã token
    When Người dùng truy cập trang "/verify-email" mà không có tham số token
    Then Hệ thống hiển thị thông báo lỗi: "Không tìm thấy mã xác minh hợp lệ."
    And Hệ thống không gửi bất kỳ yêu cầu xác minh nào đến máy chủ

  Scenario: Giới hạn tần suất gửi lại email xác minh (Rate Limit)
    Given Người dùng đã yêu cầu gửi lại email xác minh quá số lần cho phép (vượt quá 3 lần trong 15 phút)
    When Người dùng cố gắng gửi lại email xác minh
    Then Hệ thống hiển thị thông báo lỗi: "Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau."
