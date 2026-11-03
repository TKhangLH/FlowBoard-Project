
  # API request/response contract and implemented-auth scope: ../api-contract.md
Feature: Đăng ký tài khoản người dùng FlowBoard
 
  Scenario: Đăng ký tài khoản thành công bằng Email và Mật khẩu
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    And: Các trường "Tên đầy đủ", "Email", "Mật khẩu" và "Xác nhận mật khẩu" có sẵn
    When: Tôi nhập "Nguyễn Văn A" vào trường "Tên đầy đủ"
    And: Tôi nhập "nguyenvana@example.com" vào trường "Email"
    And: Tôi nhập "Matkhau@123" vào trường "Mật khẩu"
    And: Tôi nhập "Matkhau@123" vào trường "Xác nhận mật khẩu"
    And: Tôi nhấp vào nút "Đăng ký"
    Then: Tài khoản mới của tôi được tạo thành công
    And: Tôi được tự động đăng nhập vào ứng dụng
    And: Tôi được chuyển hướng đến trang bảng điều khiển chính.

  Scenario: Đăng ký tài khoản thành công bằng Google
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    And: Nút "Tiếp tục với Google" có sẵn
    When: Tôi nhấp vào nút "Tiếp tục với Google"
    And: Tôi đăng nhập vào tài khoản Google của mình thành công và cấp quyền cho ứng dụng
    Then: Tài khoản FlowBoard của tôi được tạo và liên kết với Google
    And: Tôi được tự động đăng nhập vào ứng dụng
    And: Tôi được chuyển hướng đến trang bảng điều khiển chính.

  Scenario: Đăng ký tài khoản thất bại khi Email đã tồn tại
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    And: Email "existing@example.com" đã được đăng ký trước đó
    When: Tôi nhập "Nguyễn Văn B" vào trường "Tên đầy đủ"
    And: Tôi nhập "existing@example.com" vào trường "Email"
    And: Tôi nhập "NewPassword@456" vào trường "Mật khẩu"
    And: Tôi nhập "NewPassword@456" vào trường "Xác nhận mật khẩu"
    And: Tôi nhấp vào nút "Đăng ký"
    Then: Hệ thống hiển thị thông báo lỗi "Email này đã được sử dụng. Bạn có muốn đăng nhập không?"
    And: Tài khoản mới không được tạo.

  Scenario: Đăng ký tài khoản thất bại với Email không hợp lệ
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    When: Tôi nhập "Nguyễn Văn C" vào trường "Tên đầy đủ"
    And: Tôi nhập "invalid-email" vào trường "Email"
    And: Tôi nhập "ValidPass@789" vào trường "Mật khẩu"
    And: Tôi nhập "ValidPass@789" vào trường "Xác nhận mật khẩu"
    And: Tôi nhấp vào nút "Đăng ký"
    Then: Hệ thống hiển thị thông báo lỗi "Vui lòng nhập email hợp lệ." dưới trường Email
    And: Tài khoản mới không được tạo.

  Scenario: Đăng ký tài khoản thất bại với Mật khẩu yếu
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    When: Tôi nhập "Nguyễn Văn D" vào trường "Tên đầy đủ"
    And: Tôi nhập "nguyenvand@example.com" vào trường "Email"
    And: Tôi nhập "123" vào trường "Mật khẩu"
    And: Tôi nhập "123" vào trường "Xác nhận mật khẩu"
    And: Tôi nhấp vào nút "Đăng ký"
    Then: Hệ thống hiển thị thông báo lỗi "Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt." dưới trường Mật khẩu
    And: Tài khoản mới không được tạo.

  Scenario: Đăng ký thành công và yêu cầu xác minh Email (Tùy chọn)
    Given: Tôi đang ở trang đăng ký tài khoản FlowBoard
    And: Chức năng xác minh email đang được bật
    When: Tôi nhập thông tin hợp lệ vào form đăng ký (tên, email, mật khẩu)
    And: Tôi nhấp vào nút "Đăng ký"
    Then: Hệ thống hiển thị thông báo "Vui lòng kiểm tra email của bạn để xác minh tài khoản."
    And: Một email xác minh được gửi đến địa chỉ email đã đăng ký
    And: Tài khoản của tôi ở trạng thái chưa xác minh.

Feature: Đăng nhập tài khoản người dùng FlowBoard
  Để truy cập vào các bảng của mình
  Với tư cách là một người dùng hiện tại
  Tôi muốn đăng nhập vào FlowBoard

  Scenario: Đăng nhập thành công bằng Email và Mật khẩu hợp lệ
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    And: Tài khoản "valid@example.com" với mật khẩu "ValidPass@123" đã tồn tại và được xác minh
    When: Tôi nhập "valid@example.com" vào trường "Email"
    And: Tôi nhập "ValidPass@123" vào trường "Mật khẩu"
    And: Tôi nhấp vào nút "Đăng nhập"
    Then: Tôi được đăng nhập thành công vào ứng dụng
    And: Tôi được chuyển hướng đến trang bảng điều khiển chính.

  Scenario: Đăng nhập thành công bằng tài khoản Google đã liên kết
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    And: Tài khoản FlowBoard của tôi đã được liên kết với tài khoản Google
    When: Tôi nhấp vào nút "Tiếp tục với Google"
    And: Tôi đăng nhập vào tài khoản Google của mình thành công
    Then: Tôi được đăng nhập thành công vào ứng dụng
    And: Tôi được chuyển hướng đến trang bảng điều khiển chính.

  Scenario: Đăng nhập thất bại với Email không tồn tại hoặc Mật khẩu sai
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    When: Tôi nhập "invalid@example.com" vào trường "Email"
    And: Tôi nhập "WrongPassword@123" vào trường "Mật khẩu"
    And: Tôi nhấp vào nút "Đăng nhập"
    Then: Hệ thống hiển thị thông báo lỗi "Email hoặc mật khẩu không đúng. Vui lòng thử lại."
    And: Tôi vẫn ở trang đăng nhập.

  Scenario: Đăng nhập thất bại khi tài khoản chưa được xác minh (nếu có chức năng xác minh)
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    And: Tài khoản "unverified@example.com" đã đăng ký nhưng chưa được xác minh
    When: Tôi nhập "unverified@example.com" vào trường "Email"
    And: Tôi nhập "ValidPass@123" vào trường "Mật khẩu"
    And: Tôi nhấp vào nút "Đăng nhập"
    Then: Hệ thống hiển thị thông báo lỗi "Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn."
    And: Nút "Gửi lại email xác minh" có sẵn.

  Scenario: Đăng nhập bằng tài khoản bên thứ ba chưa liên kết
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    And: Tài khoản Google của tôi chưa được liên kết với bất kỳ tài khoản FlowBoard nào
    When: Tôi nhấp vào nút "Tiếp tục với Google"
    And: Tôi đăng nhập vào tài khoản Google của mình thành công
    Then: Hệ thống hiển thị thông báo "Tài khoản Google của bạn chưa được liên kết với FlowBoard. Vui lòng đăng nhập bằng email & mật khẩu hoặc tạo tài khoản mới."
    And: Tôi vẫn ở trang đăng nhập.

Feature: Quên mật khẩu tài khoản FlowBoard
  Để có thể truy cập lại tài khoản của mình
  Với tư cách là một người dùng
  Nếu tôi quên mật khẩu, tôi muốn có thể đặt lại mật khẩu một cách an toàn

  Scenario: Gửi yêu cầu đặt lại mật khẩu thành công cho Email tồn tại
    Given: Tôi đang ở trang đăng nhập tài khoản FlowBoard
    And: Tôi nhấp vào liên kết "Quên mật khẩu?"
    And: Trang "Quên mật khẩu" được hiển thị
    And: Tài khoản "forgotten@example.com" đã tồn tại
    When: Tôi nhập "forgotten@example.com" vào trường "Email"
    And: Tôi nhấp vào nút "Gửi liên kết đặt lại"
    Then: Hệ thống hiển thị thông báo "Nếu email bạn đã nhập có trong hệ thống, chúng tôi đã gửi một liên kết đặt lại mật khẩu đến địa chỉ đó."
    And: Một email chứa liên kết đặt lại mật khẩu được gửi đến "forgotten@example.com".

  Scenario: Gửi yêu cầu đặt lại mật khẩu cho Email không tồn tại (vì lý do bảo mật)
    Given: Tôi đang ở trang "Quên mật khẩu"
    And: Email "nonexistent@example.com" không tồn tại trong hệ thống
    When: Tôi nhập "nonexistent@example.com" vào trường "Email"
    And: Tôi nhấp vào nút "Gửi liên kết đặt lại"
    Then: Hệ thống vẫn hiển thị thông báo "Nếu email bạn đã nhập có trong hệ thống, chúng tôi đã gửi một liên kết đặt lại mật khẩu đến địa chỉ đó."
    And: Không có email đặt lại mật khẩu nào được gửi đi.

  Scenario: Đặt lại mật khẩu thành công qua liên kết email
    Given: Tôi đã nhận được email đặt lại mật khẩu hợp lệ cho tài khoản "forgotten@example.com"
    And: Tôi nhấp vào liên kết đặt lại mật khẩu trong email
    And: Trang "Đặt lại mật khẩu" được hiển thị với các trường "Mật khẩu mới" và "Xác nhận mật khẩu mới"
    When: Tôi nhập "NewSecurePass@789" vào trường "Mật khẩu mới"
    And: Tôi nhập "NewSecurePass@789" vào trường "Xác nhận mật khẩu mới"
    And: Tôi nhấp vào nút "Đặt lại mật khẩu"
    Then: Hệ thống hiển thị thông báo "Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập."
    And: Mật khẩu của tài khoản "forgotten@example.com" được cập nhật
    And: Tôi được chuyển hướng đến trang đăng nhập.

  Scenario: Đặt lại mật khẩu thất bại với liên kết hết hạn/không hợp lệ
    Given: Tôi đã cố gắng nhấp vào một liên kết đặt lại mật khẩu đã hết hạn hoặc không hợp lệ
    When: Tôi truy cập trang đặt lại mật khẩu qua liên kết đó
    Then: Hệ thống hiển thị thông báo lỗi "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng thử lại."
    And: Tôi không thể đặt lại mật khẩu.

  Scenario: Đặt lại mật khẩu thất bại với mật khẩu mới không hợp lệ
    Given: Tôi đang ở trang "Đặt lại mật khẩu" với một liên kết hợp lệ
    When: Tôi nhập "weak" vào trường "Mật khẩu mới"
    And: Tôi nhập "weak" vào trường "Xác nhận mật khẩu mới"
    And: Tôi nhấp vào nút "Đặt lại mật khẩu"
    Then: Hệ thống hiển thị thông báo lỗi "Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt." dưới trường Mật khẩu mới
    And: Mật khẩu của tôi không được đặt lại.
