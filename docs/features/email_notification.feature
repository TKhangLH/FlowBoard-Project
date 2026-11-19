Feature: Thông báo qua Email (Email Notification)
  Để người dùng nhận thông báo kịp thời về các sự kiện quan trọng trong Board
  Với tư cách là thành viên của Board
  Tôi muốn nhận email khi tôi được gán vào một thẻ hoặc khi tôi tham gia bình luận,
  và có thể bật/tắt các loại thông báo email, để không bỏ lỡ công việc khi không mở FlowBoard.

  Background:
    Given Hệ thống đã cấu hình Email Service (PBI-041)
    And Người dùng "Admin User" có vai trò "Admin" trong Board "Dự án FlowBoard" với email "admin@example.com"
    And Người dùng "Member User" có vai trò "Member" trong Board "Dự án FlowBoard" với email "member@example.com"
    And Người dùng "Observer User" có vai trò "Observer" trong Board "Dự án FlowBoard" với email "observer@example.com"
    And Thẻ "Thiết kế giao diện Đăng nhập" tồn tại trong "Dự án FlowBoard"
    And "Member User" đã bật tất cả các loại thông báo email trong cài đặt cá nhân
    And "Admin User" đã bật tất cả các loại thông báo email trong cài đặt cá nhân

  Scenario: Gửi email khi người dùng được gán vào thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" chưa có người được gán
    When "Admin User" gán "Member User" vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Một email thông báo được gửi đến "member@example.com"
    And Tiêu đề email là "[FlowBoard] Bạn đã được gán vào thẻ 'Thiết kế giao diện Đăng nhập'"
    And Nội dung email bao gồm tên thẻ, tên Board, và link trực tiếp đến thẻ
    And Email không được gửi đến "admin@example.com" (người thực hiện hành động)

  Scenario: Gửi email khi có bình luận mới trên thẻ mà người dùng được gán
    Given Thẻ "Thiết kế giao diện Đăng nhập" được gán cho "Member User"
    When "Admin User" bình luận "Bạn đã xem qua phần mô tả mới chưa?" vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Một email thông báo được gửi đến "member@example.com"
    And Tiêu đề email là "[FlowBoard] Bình luận mới trên thẻ 'Thiết kế giao diện Đăng nhập'"
    And Nội dung email bao gồm nội dung bình luận, người bình luận, tên thẻ, tên Board, và link trực tiếp đến thẻ
    And Email không được gửi đến "admin@example.com" (người thực hiện hành động)

  Scenario: Người dùng có thể tùy chỉnh cài đặt nhận thông báo email
    Given Người dùng "Member User" đang xem trang "Hồ sơ cá nhân"
    When "Member User" truy cập mục "Cài đặt thông báo email"
    And "Member User" bỏ chọn tùy chọn "Nhận thông báo khi được gán vào thẻ"
    And Nhấn "Lưu thay đổi"
    Then Cài đặt của "Member User" được cập nhật để không nhận email khi được gán vào thẻ
    And Cài đặt này có hiệu lực ngay lập tức cho các sự kiện tiếp theo

  Scenario: Nội dung email notification đúng định dạng tiếng Việt và có link hành động
    Given Một email thông báo được tạo bởi hệ thống
    When Email được hiển thị trong client email của người nhận
    Then Tiêu đề và nội dung email hiển thị bằng tiếng Việt rõ ràng
    And Email chứa một nút hoặc liên kết "Xem thẻ" dẫn trực tiếp đến trang chi tiết của thẻ trên FlowBoard
    And Link này có tham số để theo dõi nguồn (ví dụ: `?ref=email_notification`)
    And Email được gửi với `rel="noopener noreferrer"` cho các liên kết an toàn

  # --- Tình huống biên ---
  Scenario: Không gửi email thông báo cho người thực hiện hành động
    Given Thẻ "Thiết kế giao diện Đăng nhập" được gán cho "Member User"
    When "Member User" tự bình luận "Mình sẽ bắt đầu làm phần này." vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Không có email thông báo nào được gửi đến "member@example.com"

  Scenario: Không gửi email nếu người dùng đã tắt loại thông báo đó
    Given Thẻ "Thiết kế giao diện Đăng nhập" được gán cho "Admin User"
    And "Admin User" đã tắt tùy chọn "Nhận thông báo khi có bình luận mới" trong cài đặt cá nhân
    When "Member User" bình luận "Nhớ review nhé!" vào thẻ "Thiết kế giao diện Đăng nhập"
    Then Không có email thông báo nào được gửi đến "admin@example.com"

  Scenario: Xử lý khi thẻ bị lưu trữ hoặc xóa trước khi email được gửi
    Given Một sự kiện kích hoạt email thông báo (ví dụ: thẻ được gán)
    And Ngay sau đó, thẻ liên quan bị lưu trữ hoặc xóa vĩnh viễn trước khi email được gửi đi
    When Hệ thống cố gắng gửi email thông báo
    Then Hệ thống phát hiện thẻ không còn tồn tại hoặc đã lưu trữ
    And Email không được gửi đi
    And Hệ thống ghi log lỗi (nếu cần) nhưng không gây crash

  Scenario: Xử lý khi người nhận không còn là thành viên của Board
    Given Một sự kiện kích hoạt email thông báo (ví dụ: thẻ được gán)
    And Người nhận email rời Board trước khi email được gửi đi
    When Hệ thống cố gắng gửi email thông báo
    Then Hệ thống phát hiện người nhận không còn quyền truy cập Board
    And Email không được gửi đi
    And Hệ thống ghi log lỗi (nếu cần) nhưng không gây crash

  Scenario: Xử lý lỗi hệ thống khi gửi email
    Given Hệ thống gặp lỗi khi cố gắng gửi email thông báo (ví dụ: Email Service API trả về lỗi 500)
    When Một sự kiện kích hoạt email thông báo
    Then Hành động chính (gán thẻ, bình luận) vẫn hoàn tất thành công
    And Hệ thống ghi log lỗi gửi email
    And Có thể thực hiện cơ chế retry (thử lại) cho việc gửi email
    And Người dùng không nhận được thông báo lỗi liên quan đến việc gửi email
