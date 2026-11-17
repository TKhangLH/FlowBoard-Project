Feature: Dịch vụ Email (Email Service)
  Để hỗ trợ các tính năng gửi email chung như Quên mật khẩu, Mời thành viên
  Với tư cách là một lập trình viên
  Tôi muốn có một dịch vụ gửi email đáng tin cậy và cấu hình được

  Scenario: Gửi email đặt lại mật khẩu thành công
    Given Hệ thống đã cấu hình Email Service
    And Có một template email cho việc đặt lại mật khẩu
    When API yêu cầu gửi email đặt lại mật khẩu đến "user@example.com"
    Then Email được gửi đi thành công đến "user@example.com"
    And Email sử dụng template đặt lại mật khẩu với tiêu đề và nội dung đúng
    And Email được gửi bất đồng bộ, không chặn phản hồi API

  Scenario: Gửi email mời thành viên thành công
    Given Hệ thống đã cấu hình Email Service
    And Có một template email cho lời mời thành viên
    When API yêu cầu gửi email mời thành viên đến "new_member@example.com" cho Board "Dự án FlowBoard"
    Then Email được gửi đi thành công đến "new_member@example.com"
    And Email sử dụng template mời thành viên với tiêu đề, nội dung và nút hành động đúng
    And Email được gửi bất đồng bộ, không chặn phản hồi API

  Scenario: Email template hiển thị đúng tiếng Việt và định dạng HTML
    Given Một email được tạo từ template
    When Email được hiển thị trong client email
    Then Email có tiêu đề, nội dung, nút hành động và chân trang hiển thị bằng tiếng Việt
    And Định dạng HTML của email được giữ nguyên, dễ đọc

  # --- Tình huống biên ---
  Scenario: Xử lý lỗi khi gửi email thất bại (ví dụ: SMTP server down)
    Given Hệ thống đã cấu hình Email Service
    And Email Service gặp lỗi tạm thời khi gửi email (ví dụ: kết nối SMTP bị gián đoạn)
    When API yêu cầu gửi email
    Then Hệ thống ghi nhận lỗi và thực hiện lại việc gửi email (retry mechanism)
    And Sau một số lần thử lại, nếu vẫn thất bại, lỗi được ghi log đầy đủ nhưng không chặn luồng chính
    And Người dùng nhận được thông báo phù hợp trên giao diện (nếu có)

  Scenario: Cấu hình Email Service qua biến môi trường
    Given Môi trường phát triển/sản xuất
    When Email Service được khởi tạo
    Then Các thông số cấu hình SMTP (host, port, user, pass, sender_address) được đọc từ biến môi trường
    And Không có thông tin xác thực nhạy cảm nào được cứng hóa trong mã nguồn hoặc Git

  Scenario: Gửi email đến địa chỉ không hợp lệ
    Given Hệ thống đã cấu hình Email Service
    When API yêu cầu gửi email đến một địa chỉ "invalid-email-format"
    Then Email Service trả về lỗi báo email không hợp lệ
    And Email không được gửi đi
    And Hệ thống ghi nhận lỗi