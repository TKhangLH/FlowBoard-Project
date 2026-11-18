Feature: Markdown cho Mô tả thẻ
  Để trình bày mô tả thẻ rõ ràng và có cấu trúc
  Với tư cách là một người dùng
  Tôi muốn viết mô tả thẻ bằng Markdown và xem bản hiển thị đã định dạng

  Scenario: Chỉnh sửa và xem trước mô tả thẻ bằng Markdown
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng chuyển sang chế độ chỉnh sửa mô tả
    And Nhập nội dung Markdown:
      """
      # Tiêu đề chính
      Đây là một đoạn **văn bản in đậm** và *in nghiêng*.

      - Mục 1
      - Mục 2

      ```javascript
      const hello = "world";
      ```
      """
    And Chuyển sang chế độ xem trước
    And Lưu mô tả
    Then Nội dung Markdown được hiển thị đã định dạng:
      And "Tiêu đề chính" hiển thị là một tiêu đề lớn
      And "văn bản in đậm" hiển thị in đậm, "in nghiêng" hiển thị in nghiêng
      And "Mục 1", "Mục 2" hiển thị dưới dạng danh sách
      And Đoạn mã JavaScript hiển thị trong khối code được định dạng
    And Mô tả đã lưu vẫn còn khi đóng và mở lại chi tiết thẻ

  Scenario: Mô tả thẻ hỗ trợ các thành phần Markdown nâng cao (GitHub Flavored Markdown)
    Given Người dùng đang xem chi tiết thẻ "Phát triển tính năng X"
    When Người dùng nhập nội dung Markdown bao gồm:
      | Thành phần Markdown         | Ví dụ                                     |
      |-----------------------------|-------------------------------------------|
      | Link                        | `[Google](https://www.google.com)`        |
      | Checkbox                    | `- [x] Hoàn thành task`                   |
      | Bảng                        | `| Header 1 | Header 2 |
|---|---|
| Cell 1 | Cell 2 |` |
    Then Các thành phần đó được hiển thị đúng định dạng trong chế độ xem trước
    And Link "Google" mở ra trang Google trong một tab mới, có `rel="noopener noreferrer"`
    And Checkbox hiển thị đúng trạng thái
    And Bảng hiển thị đúng cấu trúc

  Scenario: Chống XSS (Cross-Site Scripting) trong mô tả Markdown
    Given Người dùng đang ở chế độ chỉnh sửa mô tả thẻ
    When Người dùng nhập nội dung có script độc hại:
      """
      <script>alert('XSS Attack');</script>
      **Bình luận hợp lệ**
      """
    And Lưu mô tả
    Then Nội dung script độc hại `<script>alert('XSS Attack');</script>` bị loại bỏ hoặc được sanitize
    And Chỉ "Bình luận hợp lệ" hiển thị
    And Không có mã JavaScript nào được thực thi

  Scenario: Người dùng Observer chỉ có quyền xem mô tả thẻ
    Given Người dùng "Observer User" đang xem chi tiết thẻ "Thiết kế UI đăng nhập"
    When "Observer User" cố gắng chuyển sang chế độ chỉnh sửa mô tả
    Then Tùy chọn chỉnh sửa mô tả không hiển thị hoặc bị vô hiệu hóa
    And "Observer User" chỉ có thể xem mô tả thẻ ở chế độ đọc

  Scenario: Mô tả cũ (plain text) vẫn hiển thị đúng
    Given Có một thẻ "Thẻ cũ" với mô tả được viết bằng văn bản thuần túy trước khi hỗ trợ Markdown
    When Người dùng mở chi tiết thẻ "Thẻ cũ"
    Then Mô tả văn bản thuần túy đó vẫn hiển thị chính xác như trước
    And Không có lỗi định dạng hoặc chuyển đổi bất ngờ xảy ra