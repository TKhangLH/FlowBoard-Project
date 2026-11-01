Feature: Quản lý Bình luận (Comments) trong thẻ
  Để trao đổi thông tin, đặt câu hỏi hoặc cập nhật tiến độ
  Với tư cách là một thành viên nhóm
  Tôi muốn bình luận trực tiếp vào thẻ

  Scenario: Gửi bình luận mới vào thẻ
    Given Người dùng "Nguyễn Văn A" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    When Người dùng nhập bình luận "Mình đã bắt đầu thiết kế phần header." vào khu vực bình luận
    And Nhấn nút "Gửi"
    Then Bình luận của "Nguyễn Văn A" với nội dung "Mình đã bắt đầu thiết kế phần header." được hiển thị trong danh sách bình luận
    And Bình luận kèm theo Avatar, Tên "Nguyễn Văn A" và thời gian gửi

  Scenario: Hiển thị danh sách bình luận theo thứ tự thời gian
    Given Người dùng đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Có các bình luận đã được gửi:
      | Người gửi        | Nội dung                                 | Thời gian        |
      | Nguyễn Văn A | Đã xong phần header.                     | 10:00 AM 01/01/2026 |
      | Trần Thị B   | Cần review phần footer.                  | 10:05 AM 01/01/2026 |
    When Người dùng xem danh sách bình luận
    Then Các bình luận được hiển thị theo thứ tự thời gian tăng dần, với bình luận mới nhất ở cuối:
      | Người gửi        | Nội dung                                 | Thời gian        |
      | Nguyễn Văn A | Đã xong phần header.                     | 10:00 AM 01/01/2026 |
      | Trần Thị B   | Cần review phần footer.                  | 10:05 AM 01/01/2026 |

  Scenario: Chỉnh sửa bình luận của chính mình
    Given Người dùng "Nguyễn Văn A" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Bình luận của "Nguyễn Văn A": "Mình đã bắt đầu thiết kế phần header." đã được gửi
    When Người dùng chọn chỉnh sửa bình luận đó
    And Sửa nội dung thành "Mình đã hoàn thành thiết kế phần header."
    And Nhấn "Lưu"
    Then Bình luận của "Nguyễn Văn A" được cập nhật thành "Mình đã hoàn thành thiết kế phần header."

  Scenario: Xóa bình luận của chính mình
    Given Người dùng "Nguyễn Văn A" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Bình luận của "Nguyễn Văn A": "Mình đã hoàn thành thiết kế phần header." đã được gửi
    When Người dùng chọn xóa bình luận đó
    And Xác nhận xóa
    Then Bình luận đó không còn hiển thị trong danh sách bình luận

  Scenario: Không thể chỉnh sửa hoặc xóa bình luận của người khác
    Given Người dùng "Nguyễn Văn A" đang xem chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Bình luận của "Trần Thị B": "Cần review phần footer." đã được gửi
    When "Nguyễn Văn A" cố gắng chỉnh sửa bình luận của "Trần Thị B"
    Then Tùy chọn chỉnh sửa không hiển thị hoặc bị vô hiệu hóa
    When "Nguyễn Văn A" cố gắng xóa bình luận của "Trần Thị B"
    Then Tùy chọn xóa không hiển thị hoặc bị vô hiệu hóa

