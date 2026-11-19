Feature: Chức năng @mention thành viên trong bình luận thẻ
  Để người dùng có thể dễ dàng nhắc đến đồng đội và thu hút sự chú ý của họ
  Với tư cách là thành viên của Board
  Tôi muốn có thể gõ "@" để tìm kiếm và nhắc tên các thành viên khác trong bình luận

  Background:
    Given Người dùng "Admin User" có vai trò "Admin" trong Board "Dự án FlowBoard"
    And Người dùng "Member User" có vai trò "Member" trong Board "Dự án FlowBoard"
    And Người dùng "Observer User" có vai trò "Observer" trong Board "Dự án FlowBoard"
    And Thẻ "Thiết kế giao diện Đăng nhập" tồn tại trong "Dự án FlowBoard"
    And Các thành viên hiện tại của "Dự án FlowBoard" bao gồm "Admin User", "Member User", "Trần Thị B"

  Scenario: Hiển thị danh sách gợi ý thành viên khi gõ "@"
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" nhập "@" vào ô bình luận
    Then Hệ thống hiển thị danh sách gợi ý các thành viên của Board (ví dụ: "Admin User", "Member User", "Trần Thị B")
    When "Member User" tiếp tục nhập "Trần"
    Then Danh sách gợi ý được lọc chỉ hiển thị "Trần Thị B"
    When "Member User" chọn "Trần Thị B" từ danh sách gợi ý bằng chuột hoặc phím Enter
    Then Tên "@Trần Thị B" được chèn vào ô bình luận
    And "@Trần Thị B" hiển thị nổi bật trong ô bình luận

  Scenario: Gửi bình luận có @mention thành công
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And "Trần Thị B" là thành viên của "Dự án FlowBoard"
    When "Member User" nhập bình luận "Cần @Trần Thị B kiểm tra lại phần này."
    And Nhấn nút "Gửi"
    Then Bình luận "Cần @Trần Thị B kiểm tra lại phần này." được hiển thị trong danh sách bình luận
    And "@Trần Thị B" hiển thị nổi bật
    And Hệ thống lưu trữ mention với user_id của "Trần Thị B" liên kết với bình luận
    And Hệ thống gửi thông báo (email hoặc in-app) cho "Trần Thị B" (nếu PBI-050 đã hoàn thành và cài đặt cho phép)
    And "Member User" không nhận được thông báo cho chính mình

  Scenario: Chỉnh sửa bình luận có @mention
    Given Người dùng "Member User" có bình luận "Cần @Trần Thị B kiểm tra lại phần này." trên thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" chỉnh sửa bình luận thành "Đã xong phần @Trần Thị B, cần @Admin User kiểm tra lại."
    And Nhấn "Lưu"
    Then Bình luận được cập nhật thành "Đã xong phần @Trần Thị B, cần @Admin User kiểm tra lại."
    And Mention đến "Trần Thị B" vẫn được duy trì, mention "Admin User" mới được thêm vào
    And Dữ liệu mention dưới BE được cập nhật tương ứng

  Scenario: Xóa bình luận có @mention
    Given Người dùng "Member User" có bình luận "Cần @Trần Thị B kiểm tra lại phần này." trên thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" chọn xóa bình luận đó
    And Xác nhận xóa
    Then Bình luận không còn hiển thị trong danh sách bình luận
    And Dữ liệu mention liên quan đến bình luận đó cũng bị xóa khỏi hệ thống

  # --- Tình huống biên ---
  Scenario: Không tìm thấy thành viên khi gõ @
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" nhập "@NgườiKhôngTồnTại" vào ô bình luận
    Then Hệ thống hiển thị thông báo "Không tìm thấy thành viên" trong danh sách gợi ý (hoặc không hiển thị gợi ý nào)

  Scenario: Gắn nhiều lần cùng một thành viên trong một bình luận
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" nhập bình luận "Xin chào @Trần Thị B, @Trần Thị B có thể xem giúp tôi không?"
    And Nhấn nút "Gửi"
    Then Bình luận hiển thị với cả hai lần mention "Trần Thị B" được làm nổi bật
    And Hệ thống chỉ ghi nhận một mention duy nhất đến user_id của "Trần Thị B" cho mục đích thông báo

  Scenario: Mention một thành viên đã rời Board hoặc không còn tồn tại
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And "Người dùng đã rời" từng là thành viên của Board nhưng nay đã rời đi
    When "Member User" nhập bình luận "Thông tin cho @Người dùng đã rời"
    And Nhấn nút "Gửi"
    Then Bình luận hiển thị với "@Người dùng đã rời" được làm nổi bật (nhưng có thể hiển thị khác đi, ví dụ: màu xám, không click được)
    And Không có thông báo nào được gửi đến "Người dùng đã rời"

  Scenario: Phân quyền: Observer không thể tạo @mention
    Given Người dùng "Observer User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When "Observer User" cố gắng nhập "@" vào ô bình luận
    Then Chức năng gợi ý @mention không hiển thị
    And Nếu cố gắng gửi bình luận với "@tên_người" thì chỉ được lưu dưới dạng văn bản thuần túy, không có mention

  Scenario: Nội dung bình luận được escape để chống XSS
    Given Người dùng "Member User" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When "Member User" nhập bình luận "Một @tênuser <script>alert('XSS');</script> đã được nhắc."
    And Nhấn nút "Gửi"
    Then Bình luận hiển thị với "@tênuser" nổi bật
    And Phần `<script>alert('XSS');</script>` bị loại bỏ hoặc được sanitize hoàn toàn
    And Không có mã JavaScript nào được thực thi

