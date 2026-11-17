# language: vi
Feature: Quên Mật Khẩu (Forgot Password)
  Với tư cách là người dùng đã quên mật khẩu của mình
  Tôi muốn đặt lại mật khẩu qua email
  Để tôi có thể lấy lại quyền truy cập vào tài khoản của mình mà không cần sự can thiệp của quản trị viên

  Scenario: Người dùng yêu cầu đặt lại mật khẩu thành công (User successfully requests a password reset)
    Cho trước người dùng hiện có với email "test@example.com"
    Và hệ thống đang trực tuyến
    Khi người dùng yêu cầu đặt lại mật khẩu cho "test@example.com"
    Thì một email đặt lại mật khẩu được gửi đến "test@example.com"
    Và một token đặt lại mật khẩu được lưu trữ trong cơ sở dữ liệu, có giá trị trong 15-30 phút và đã được hash
    Và phản hồi cho biết thành công mà không tiết lộ sự tồn tại của email

  Scenario: Người dùng cố gắng yêu cầu đặt lại mật khẩu cho email không tồn tại (User attempts to request a password reset for a non-existent email)
    Cho trước người dùng không tồn tại với email "nonexistent@example.com"
    Và hệ thống đang trực tuyến
    Khi người dùng yêu cầu đặt lại mật khẩu cho "nonexistent@example.com"
    Thì không có email đặt lại mật khẩu nào được gửi
    Và không có token đặt lại mật khẩu nào được lưu trữ trong cơ sở dữ liệu
    Và phản hồi cho biết thành công mà không tiết lộ sự tồn tại của email

  Scenario: Người dùng đặt lại mật khẩu thành công bằng token hợp lệ (User successfully resets password with a valid token)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    Khi người dùng nhập mật khẩu mạnh mới "NewSecurePassword123!"
    Và xác nhận mật khẩu mới
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu của người dùng được cập nhật bằng cách sử dụng argon2id
    Và tất cả các phiên đăng nhập và token cũ của người dùng đều bị thu hồi
    Và người dùng được chuyển hướng đến trang đăng nhập
    Và một thông báo thành công được hiển thị

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token đã hết hạn (User attempts to reset password with an expired token)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu đã hết hạn đã được cấp và gửi đến "test@example.com"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token đã hết hạn
    Khi người dùng nhập mật khẩu mới "NewSecurePassword123!"
    Và xác nhận mật khẩu mới
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu không được cập nhật
    Và một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token đã được sử dụng (User attempts to reset password with an already used token)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu đã được cấp, đã được sử dụng và gửi đến "test@example.com"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token đã được sử dụng
    Khi người dùng nhập mật khẩu mới "NewSecurePassword123!"
    Và xác nhận mật khẩu mới
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu không được cập nhật
    Và một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng token không hợp lệ (User attempts to reset password with an invalid token)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu không hợp lệ "invalid_token"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token không hợp lệ
    Khi người dùng nhập mật khẩu mới "NewSecurePassword123!"
    Và xác nhận mật khẩu mới
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu không được cập nhật
    Và một thông báo lỗi "Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ" được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu bằng mật khẩu yếu (User attempts to reset password with weak password)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    Khi người dùng nhập mật khẩu yếu "password"
    Và xác nhận mật khẩu yếu
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu không được cập nhật
    Và một thông báo lỗi về độ mạnh của mật khẩu được hiển thị trên giao diện người dùng

  Scenario: Người dùng cố gắng đặt lại mật khẩu với xác nhận không khớp (User attempts to reset password with mismatched confirmation)
    Cho trước người dùng hiện có với email "test@example.com"
    Và một token đặt lại mật khẩu hợp lệ đã được cấp và gửi đến "test@example.com"
    Và người dùng điều hướng đến trang đặt lại mật khẩu với token hợp lệ
    Khi người dùng nhập mật khẩu mạnh mới "NewSecurePassword123!"
    Và xác nhận bằng mật khẩu không khớp "MismatchPassword123!"
    Và gửi biểu mẫu đặt lại mật khẩu
    Thì mật khẩu không được cập nhật
    Và một thông báo lỗi "Mật khẩu không khớp" được hiển thị trên giao diện người dùng

  Scenario: Giới hạn tốc độ cho các yêu cầu đặt lại mật khẩu (Rate limiting for password reset requests)
    Cho trước hệ thống đã bật giới hạn tốc độ cho các yêu cầu đặt lại mật khẩu
    Và một người dùng gần đây đã yêu cầu đặt lại mật khẩu cho "test@example.com"
    Khi người dùng cố gắng yêu cầu đặt lại mật khẩu khác cho "test@example.com" trong khoảng thời gian giới hạn tốc độ
    Thì hệ thống từ chối yêu cầu
    Và một thông báo lỗi "Quá nhiều yêu cầu. Vui lòng thử lại sau." được hiển thị