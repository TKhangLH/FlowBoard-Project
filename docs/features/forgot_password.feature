Feature: Quên Mật Khẩu (Forgot Password)
  Với tư cách là người dùng đã quên mật khẩu của mình
  Tôi muốn đặt lại mật khẩu qua email
  Để tôi có thể lấy lại quyền truy cập vào tài khoản của mình mà không cần sự can thiệp của quản trị viên

  Scenario: Người dùng yêu cầu đặt lại mật khẩu thành công (User successfully requests a password reset)
    Given người dùng hiện có với email "test@example.com"
    And hệ thống đang trực tuyến
    When người dùng yêu cầu đặt lại mật khẩu cho "test@example.com"
    Then một email đặt lại mật khẩu được đưa vào hàng đợi gửi đến "test@example.com"
    And một token đặt lại mật khẩu được lưu trữ trong cơ sở dữ liệu, có giá trị trong 20 phút và đã được hash
    And phản hồi cho biết thành công mà không tiết lộ sự tồn tại của email

  Scenario: Người dùng cố gắng yêu cầu đặt lại mật khẩu cho email không tồn tại (User attempts to request a password reset for a non-existent email)
    Given người dùng không tồn tại với email "nonexistent@example.com"
    And hệ thống đang trực tuyến
    When người dùng yêu cầu đặt lại mật khẩu cho "nonexistent@example.com"
    Then không có email đặt lại mật khẩu nào được gửi
    And không có token đặt lại mật khẩu nào được lưu trữ trong cơ sở dữ liệu
    And phản hồi cho biết thành công mà không tiết lộ sự tồn tại của email

  Scenario: Người dùng đặt lại mật khẩu thành công bằng token hợp lệ (User successfully resets password with a valid token)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    When người dùng nhập mật khẩu mạnh mới "NewSecurePassword123!"
    And xác nhận mật khẩu mới
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu của người dùng được cập nhật bằng cách sử dụng argon2id
    And tất cả các phiên đăng nhập và token cũ của người dùng đều bị thu hồi
    And người dùng được chuyển hướng đến trang đăng nhập
    And một thông báo thành công được hiển thị

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token đã hết hạn (User attempts to reset password with an expired token)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu đã hết hạn đã được cấp và gửi đến "test@example.com"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token đã hết hạn
    When người dùng nhập mật khẩu mới "NewSecurePassword123!"
    And xác nhận mật khẩu mới
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu không được cập nhật
    And một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token đã được sử dụng (User attempts to reset password with an already used token)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu đã được cấp, đã được sử dụng và gửi đến "test@example.com"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token đã được sử dụng
    When người dùng nhập mật khẩu mới "NewSecurePassword123!"
    And xác nhận mật khẩu mới
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu không được cập nhật
    And một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token không hợp lệ (User attempts to reset password with an invalid token)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu không hợp lệ "invalid_token"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token không hợp lệ
    When người dùng nhập mật khẩu mới "NewSecurePassword123!"
    And xác nhận mật khẩu mới
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu không được cập nhật
    And một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng mật khẩu yếu (User attempts to reset password with weak password)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    When người dùng nhập mật khẩu yếu "password"
    And xác nhận mật khẩu yếu
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu không được cập nhật
    And một thông báo lỗi về độ mạnh của mật khẩu được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu với xác nhận không khớp (User attempts to reset password with mismatched confirmation)
    Given người dùng hiện có với email "test@example.com"
    And một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    And người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    When người dùng nhập mật khẩu mạnh mới "NewSecurePassword123!"
    And xác nhận bằng mật khẩu không khớp "MismatchPassword123!"
    And gửi biểu mẫu đặt lại mật khẩu
    Then mật khẩu không được cập nhật
    And một thông báo lỗi "Mật khẩu không khớp" được hiển thị trên giao diện người dùng

  Scenario: Giới hạn tốc độ cho các yêu cầu đặt lại mật khẩu (Rate limiting for password reset requests)
    Given hệ thống đã bật giới hạn tốc độ cho các yêu cầu đặt lại mật khẩu
    And một người dùng gần đây đã yêu cầu đặt lại mật khẩu cho "test@example.com"
    When người dùng cố gắng yêu cầu đặt lại mật khẩu khác cho "test@example.com" trong khoảng thời gian giới hạn tốc độ
    Then hệ thống từ chối yêu cầu
    And một thông báo lỗi "Quá nhiều yêu cầu. Vui lòng thử lại sau." được hiển thị