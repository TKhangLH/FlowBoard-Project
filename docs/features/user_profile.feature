Feature: Quản lý Hồ sơ cá nhân
  Để thông tin hiển thị chính xác và tài khoản an toàn
  Với tư cách là một người dùng
  Tôi muốn quản lý thông tin hồ sơ cá nhân của mình (tên hiển thị, ảnh đại diện, mật khẩu)

  Scenario: Xem thông tin hồ sơ cá nhân
    Given Người dùng "Nguyễn Văn A" đã đăng nhập
    And Thông tin hồ sơ của "Nguyễn Văn A" bao gồm tên "Nguyễn Văn A", email "nguyenvana@example.com"
    When Người dùng truy cập trang "Hồ sơ cá nhân"
    Then Thông tin "Tên hiển thị: Nguyễn Văn A", "Email: nguyenvana@example.com" được hiển thị chính xác
    And Ảnh đại diện hiện tại (nếu có) được hiển thị

  Scenario: Cập nhật tên hiển thị thành công
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng nhập tên hiển thị mới là "John Doe" vào trường "Tên hiển thị"
    And Nhấn "Lưu thay đổi"
    Then Tên hiển thị của người dùng được cập nhật thành "John Doe"
    And Hệ thống hiển thị thông báo "Cập nhật hồ sơ thành công"
    And Tên "John Doe" hiển thị đồng bộ ở các nơi khác trong ứng dụng (ví dụ: Assignee, Comment, Activity Log)

  Scenario: Thay đổi mật khẩu thành công
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    And Mật khẩu hiện tại của "Nguyễn Văn A" là "OldPass@123"
    When Người dùng nhập "OldPass@123" vào trường "Mật khẩu cũ"
    And Nhập "NewPass@456" vào trường "Mật khẩu mới"
    And Nhập "NewPass@456" vào trường "Xác nhận mật khẩu mới"
    And Nhấn "Thay đổi mật khẩu"
    Then Mật khẩu của người dùng được cập nhật
    And Hệ thống hiển thị thông báo "Thay đổi mật khẩu thành công"
    And Người dùng có thể đăng nhập bằng mật khẩu mới

  Scenario: Tải ảnh đại diện thành công
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng chọn một file ảnh "avatar.jpg" (dung lượng < 2MB, định dạng JPG) để tải lên
    And Nhấn "Tải lên ảnh"
    Then Ảnh "avatar.jpg" được tải lên thành công
    And Ảnh đại diện mới được hiển thị trên trang hồ sơ và các nơi khác trong ứng dụng
    And Hệ thống hiển thị thông báo "Tải ảnh đại diện thành công"

  # --- Tình huống biên ---
  Scenario: Cập nhật tên hiển thị thất bại do tên trống
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng xóa hết nội dung trong trường "Tên hiển thị" (để trống)
    And Nhấn "Lưu thay đổi"
    Then Hệ thống hiển thị thông báo lỗi "Tên hiển thị không được để trống"
    And Tên hiển thị của người dùng không thay đổi

  Scenario: Thay đổi mật khẩu thất bại do mật khẩu cũ không đúng
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng nhập "WrongOldPass" vào trường "Mật khẩu cũ"
    And Nhập "NewPass@456" vào trường "Mật khẩu mới"
    And Nhập "NewPass@456" vào trường "Xác nhận mật khẩu mới"
    And Nhấn "Thay đổi mật khẩu"
    Then Hệ thống hiển thị thông báo lỗi "Mật khẩu cũ không đúng"
    And Mật khẩu của người dùng không thay đổi

  Scenario: Thay đổi mật khẩu thất bại do mật khẩu mới không khớp
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng nhập "OldPass@123" vào trường "Mật khẩu cũ"
    And Nhập "NewPass@456" vào trường "Mật khẩu mới"
    And Nhập "MismatchPass@789" vào trường "Xác nhận mật khẩu mới"
    And Nhấn "Thay đổi mật khẩu"
    Then Hệ thống hiển thị thông báo lỗi "Mật khẩu mới và xác nhận mật khẩu không khớp"
    And Mật khẩu của người dùng không thay đổi

  Scenario: Tải ảnh đại diện thất bại do file quá lớn
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng chọn một file ảnh "large_avatar.jpg" (dung lượng > 2MB) để tải lên
    And Nhấn "Tải lên ảnh"
    Then Hệ thống hiển thị thông báo lỗi "Kích thước ảnh không được vượt quá 2MB"
    And Ảnh đại diện của người dùng không thay đổi

  Scenario: Tải ảnh đại diện thất bại do định dạng file không hợp lệ
    Given Người dùng "Nguyễn Văn A" đang xem trang "Hồ sơ cá nhân"
    When Người dùng chọn một file "document.pdf" (định dạng không phải JPG/PNG/WEBP) để tải lên
    And Nhấn "Tải lên ảnh"
    Then Hệ thống hiển thị thông báo lỗi "Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP."
    And Ảnh đại diện của người dùng không thay đổi

  Scenario: Tên hiển thị và Avatar được đồng bộ trên các giao diện khác nhau
    Given Người dùng "Nguyễn Văn A" đã cập nhật tên thành "John Doe" và tải lên avatar mới
    When Người dùng xem một thẻ mà "Nguyễn Văn A" được gán
    Then Tên "John Doe" và avatar mới của "Nguyễn Văn A" hiển thị trên thẻ đó
    When Người dùng xem Activity Log của một thẻ
    Then Tên "John Doe" và avatar mới của "Nguyễn Văn A" hiển thị trong các hoạt động của người đó
    When Người dùng xem danh sách thành viên trong Board
    Then Tên "John Doe" và avatar mới của "Nguyễn Văn A" hiển thị trong danh sách