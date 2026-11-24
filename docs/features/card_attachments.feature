Feature: Đính kèm file & Ảnh bìa cho thẻ
  Để lưu trữ thông tin liên quan tập trung và nhận diện trực quan trên bảng
  Với tư cách là một thành viên của Board
  Tôi muốn đính kèm tài liệu, hình ảnh vào thẻ và đặt ảnh làm ảnh bìa của thẻ

  Scenario: Đính kèm file thành công vào thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng chọn tùy chọn "Đính kèm file"
    And Tải lên một file "design_spec.pdf" (dung lượng < 10MB)
    Then File "design_spec.pdf" được đính kèm thành công vào thẻ
    And Thông tin file (tên, kích thước, người tải lên) hiển thị trong chi tiết thẻ
    And Một hoạt động "đã đính kèm file 'design_spec.pdf'" được ghi nhận vào Activity Log

  Scenario: Đính kèm hình ảnh thành công và hiển thị bản xem trước
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng chọn tùy chọn "Đính kèm file"
    And Tải lên một file ảnh "mockup.png" (dung lượng < 10MB)
    Then File "mockup.png" được đính kèm thành công vào thẻ
    And Bản xem trước (thumbnail) của "mockup.png" hiển thị trong chi tiết thẻ
    And Một hoạt động "đã đính kèm ảnh 'mockup.png'" được ghi nhận vào Activity Log

  Scenario: Đặt ảnh đính kèm làm ảnh bìa cho thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And File ảnh "banner_image.jpg" đã được đính kèm vào thẻ
    When Người dùng chọn file "banner_image.jpg"
    And Chọn tùy chọn "Đặt làm ảnh bìa"
    Then Ảnh "banner_image.jpg" được đặt làm ảnh bìa cho thẻ
    And Ảnh bìa hiển thị trên mặt trước của thẻ ở Kanban View
    And Ảnh bìa hiển thị trên thẻ ở Kanban View và List View
    And Ảnh bìa không hiển thị trong Table View

  Scenario: Gỡ bỏ file đính kèm khỏi thẻ
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And File "design_spec.pdf" đã được đính kèm vào thẻ
    When Người dùng chọn file "design_spec.pdf"
    And Chọn tùy chọn "Gỡ bỏ đính kèm"
    And Xác nhận hành động
    Then File "design_spec.pdf" bị gỡ bỏ khỏi thẻ
    And File không còn hiển thị trong chi tiết thẻ
    And Một hoạt động "đã gỡ bỏ đính kèm 'design_spec.pdf'" được ghi nhận vào Activity Log

  Scenario: Xóa ảnh bìa khỏi thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" có "banner_image.jpg" làm ảnh bìa
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Xóa ảnh bìa"
    Then Ảnh bìa "banner_image.jpg" bị gỡ bỏ khỏi thẻ
    And Thẻ không còn ảnh bìa hiển thị trên Kanban View

  # --- Tình huống biên ---
  Scenario: File đính kèm vượt quá dung lượng tối đa (10MB)
    Given Người dùng đang xem chi tiết thẻ
    When Người dùng cố gắng tải lên một file có dung lượng > 10MB
    Then Hệ thống hiển thị thông báo lỗi "Kích thước file không được vượt quá 10MB"
    And File không được tải lên

  Scenario: File đính kèm sai định dạng MIME
    Given Người dùng đang xem chi tiết thẻ
    When Người dùng cố gắng tải lên một file có định dạng không hợp lệ (ví dụ: .exe, .bat)
    Then Hệ thống hiển thị thông báo lỗi "Định dạng file không hợp lệ"
    And File không được tải lên
    And Hệ thống ghi log lỗi bảo mật (nếu cần)

  Scenario: Observer không có quyền xóa file đính kèm hoặc ảnh bìa
    Given Người dùng "Observer User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Thẻ có file "design_spec.pdf" đính kèm và "banner_image.jpg" làm ảnh bìa
    When "Observer User" cố gắng chọn tùy chọn "Gỡ bỏ đính kèm" cho "design_spec.pdf"
    Then Tùy chọn "Gỡ bỏ đính kèm" không hiển thị hoặc bị vô hiệu hóa
    When "Observer User" cố gắng chọn tùy chọn "Xóa ảnh bìa"
    Then Tùy chọn "Xóa ảnh bìa" không hiển thị hoặc bị vô hiệu hóa
    And Nếu cố gắng gọi API, hệ thống trả về lỗi 403 Forbidden

  Scenario: Người dùng Guest không có quyền xóa file đính kèm hoặc ảnh bìa
    Given Người dùng "Guest User" không có quyền trên Board
    When "Guest User" cố gắng gọi API để xóa file đính kèm hoặc ảnh bìa
    Then API trả về lỗi 403 Forbidden
