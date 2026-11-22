Feature: Tìm kiếm toàn hệ thống
  Để tìm kiếm nhanh thẻ và bảng trên toàn bộ các dự án mình tham gia
  Với tư cách là một người dùng FlowBoard
  Tôi muốn tìm kiếm nhanh thẻ và bảng trên toàn bộ các dự án mình tham gia bằng từ khóa (kể cả tiếng Việt không dấu), để tra cứu thông tin nhanh chóng.

  Scenario: Tìm kiếm thẻ và bảng theo từ khóa tiếng Việt không dấu
    Given Người dùng đã đăng nhập
    And Có các thẻ "Thiết kế giao diện Đăng nhập", "Phát triển API" và Board "Dự án FlowBoard"
    When Người dùng nhập từ khóa "thiet ke" vào ô tìm kiếm toàn hệ thống
    Then Kết quả tìm kiếm hiển thị "Thiết kế giao diện Đăng nhập" (thẻ) và "Dự án FlowBoard" (nếu tên board chứa từ khóa hoặc thẻ thuộc board đó)
    And Kết quả tìm kiếm bỏ qua dấu tiếng Việt

  Scenario: Tìm kiếm hiển thị kết quả từ các Board người dùng có quyền truy cập
    Given Người dùng "Member User" có quyền truy cập vào "Board A" và "Board B"
    And "Board A" có thẻ "Task A1", "Board B" có thẻ "Task B1"
    And "Member User" không có quyền truy cập vào "Board C" có thẻ "Task C1"
    When "Member User" nhập từ khóa "task" vào ô tìm kiếm
    Then Kết quả tìm kiếm hiển thị "Task A1" và "Task B1"
    And "Task C1" không hiển thị trong kết quả tìm kiếm

  Scenario: Hỗ trợ tìm kiếm theo nhiều loại mục (thẻ, bảng)
    Given Người dùng đã đăng nhập
    And Có thẻ "Thiết kế UI", List "Cần làm" và Board "Dự án FlowBoard"
    When Người dùng nhập từ khóa "ui" vào ô tìm kiếm
    Then Kết quả tìm kiếm hiển thị thẻ "Thiết kế UI" và Board "Dự án FlowBoard" (nếu có liên quan)
    And Kết quả tìm kiếm phân loại rõ ràng giữa Thẻ và Board

  Scenario: API hỗ trợ tìm kiếm có phân trang và tùy chỉnh hiển thị
    Given Hệ thống Backend đã triển khai endpoint GET /api/search?q=&type=&boardId=
    When Client gọi API tìm kiếm với các tham số query (từ khóa), type (loại mục), boardId (nếu muốn tìm trong board cụ thể)
    Then API trả về danh sách kết quả tìm kiếm theo phân trang
    And Kết quả bao gồm thông tin cần thiết để hiển thị (ví dụ: tên, mô tả ngắn, ID, loại, boardId)
    And API sử dụng FTS (Full-Text Search) với extension `unaccent` để tìm kiếm tiếng Việt không dấu

  Scenario: Giao diện tìm kiếm trong Header có debounce và hotkey
    Given Người dùng đang ở bất kỳ trang nào trong FlowBoard
    When Người dùng nhấn tổ hợp phím `Ctrl + K` hoặc `Cmd + K`
    Then Ô tìm kiếm toàn hệ thống trên Header được focus và mở ra
    When Người dùng nhập từ khóa vào ô tìm kiếm
    Then Hệ thống thực hiện debounce để gửi yêu cầu API tìm kiếm sau một khoảng thời gian ngắn không gõ phím
    And Một dropdown hiển thị kết quả tìm kiếm ngay bên dưới ô tìm kiếm

  Scenario: Edge case: Tìm kiếm chỉ chứa khoảng trắng không gửi request
    Given Người dùng đang ở ô tìm kiếm toàn hệ thống
    When Người dùng nhập "   " (chỉ khoảng trắng) vào ô tìm kiếm
    Then Hệ thống không gửi bất kỳ yêu cầu tìm kiếm nào đến API
    And Dropdown kết quả tìm kiếm không hiển thị hoặc hiển thị thông báo "Vui lòng nhập từ khóa để tìm kiếm"

  Scenario: Edge case: Người dùng tuyệt đối không thể thấy/bảng dự án riêng tư nếu không phải thành viên
    Given Người dùng "Guest User" không phải là thành viên của "Board Riêng tư"
    And "Board Riêng tư" chứa thẻ "Thông tin mật"
    When "Guest User" nhập từ khóa "thong tin mat" vào ô tìm kiếm toàn hệ thống
    Then "Board Riêng tư" và thẻ "Thông tin mật" không hiển thị trong kết quả tìm kiếm
    And Hệ thống đảm bảo tính bảo mật, không để lộ thông tin về các Board mà người dùng không có quyền truy cập.
