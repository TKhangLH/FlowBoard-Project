Feature: Đăng nhập
  Là người dùng FlowBoard đã có tài khoản
  Tôi muốn đăng nhập bằng email và mật khẩu
  Để truy cập không gian làm việc của mình

  Background:
    Given tài khoản "tester@example.test" đang hoạt động với mật khẩu "CorrectPass123!"
    And tôi đang ở trang Đăng nhập

  Scenario: Đăng nhập thành công với thông tin hợp lệ
    When tôi nhập email "tester@example.test"
    And tôi nhập mật khẩu "CorrectPass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi được xác thực thành công
    And tôi được chuyển đến không gian làm việc
    And phiên đăng nhập của tôi được duy trì khi tải lại trang

  Scenario: Không đăng nhập được với mật khẩu không chính xác
    When tôi nhập email "tester@example.test"
    And tôi nhập mật khẩu "WrongPass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy thông báo "Email hoặc mật khẩu không chính xác"
    And tôi chưa được xác thực

  Scenario: Không đăng nhập được với email chưa đăng ký
    When tôi nhập email "unknown@example.test"
    And tôi nhập mật khẩu "CorrectPass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy thông báo "Email hoặc mật khẩu không chính xác"
    And tôi chưa được xác thực

  Scenario Outline: Không gửi biểu mẫu khi thiếu thông tin bắt buộc
    When tôi nhập email "<email>"
    And tôi nhập mật khẩu "<mat_khau>"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy lỗi xác thực cho các trường bắt buộc còn thiếu: "<truong_thieu>"
    And yêu cầu đăng nhập không được gửi đi
    And tôi chưa được xác thực

    Examples:
      | email                 | mat_khau       | truong_thieu |
      |                       | CorrectPass123! | email        |
      | tester@example.test   |                | mật khẩu     |
      |                       |                | email và mật khẩu |

  Scenario: Không gửi biểu mẫu khi email sai định dạng
    When tôi nhập email "khong-phai-email"
    And tôi nhập mật khẩu "CorrectPass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy lỗi xác thực email không hợp lệ
    And yêu cầu đăng nhập không được gửi đi
    And tôi chưa được xác thực

  Scenario: Mật khẩu phân biệt chữ hoa và chữ thường
    When tôi nhập email "tester@example.test"
    And tôi nhập mật khẩu "correctpass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy thông báo "Email hoặc mật khẩu không chính xác"
    And tôi chưa được xác thực

  Scenario: Xử lý lỗi khi dịch vụ đăng nhập không khả dụng
    Given dịch vụ đăng nhập không khả dụng
    When tôi nhập email "tester@example.test"
    And tôi nhập mật khẩu "CorrectPass123!"
    And tôi gửi biểu mẫu đăng nhập
    Then tôi vẫn ở trang Đăng nhập
    And tôi thấy thông báo rằng đăng nhập tạm thời không khả dụng
    And thông tin tôi đã nhập vẫn được giữ lại, ngoại trừ mật khẩu
    And tôi chưa được xác thực