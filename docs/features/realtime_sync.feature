Feature: Đồng bộ thay đổi Realtime giữa các trình duyệt (Websocket)
  Để thành viên làm việc trên Board thấy các thay đổi ngay lập tức
  Với tư cách là một thành viên đang làm việc trên Board
  Tôi muốn thấy các thay đổi về thẻ, danh sách và bình luận cập nhật ngay lập tức mà không cần tải lại trang, để phối hợp trong trong nhóm theo thời gian thực.

  Scenario: Cập nhật thẻ hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    When "User A" đổi tên thẻ "Thiết kế giao diện Đăng nhập" thành "Thiết kế UI đăng nhập"
    Then Thay đổi này được đồng bộ và hiển thị ngay lập tức trên trình duyệt của "User B"
    And "User B" không cần tải lại trang để thấy sự thay đổi

  Scenario: Tạo thẻ mới hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    When "User A" tạo thẻ mới "Kiểm tra tính năng đăng nhập" trong List "Cần làm"
    Then Thẻ "Kiểm tra tính năng đăng nhập" hiển thị ngay lập tức trong List "Cần làm" trên trình duyệt của "User B"

  Scenario: Di chuyển thẻ hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    And Thẻ "Thiết kế UI đăng nhập" đang ở List "Cần làm"
    When "User A" kéo thẻ "Thiết kế UI đăng nhập" từ List "Cần làm" sang List "Đang thực hiện"
    Then Thẻ "Thiết kế UI đăng nhập" di chuyển ngay lập tức sang List "Đang thực hiện" trên trình duyệt của "User B"

  Scenario: Xóa thẻ hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    And Thẻ "Thiết kế UI đăng nhập" đang tồn tại trong Board
    When "User A" xóa thẻ "Thiết kế UI đăng nhập"
    Then Thẻ "Thiết kế UI đăng nhập" biến mất ngay lập tức khỏi Board trên trình duyệt của "User B"

  Scenario: Thêm bình luận hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem chi tiết thẻ "Thiết kế UI đăng nhập"
    When "User A" gửi bình luận "Hoàn thành phần header rồi nhé!"
    Then Bình luận của "User A" hiển thị ngay lập tức trong danh sách bình luận trên trình duyệt của "User B"

  Scenario: Websocket gateway xác thực token và phân tách room theo boardId
    Given Một người dùng cố gắng kết nối WebSocket đến hệ thống
    When Người dùng gửi yêu cầu kết nối WebSocket với token xác thực
    Then Hệ thống WebSocket gateway xác thực token thành công
    And Người dùng được kết nối vào room WebSocket tương ứng với các Board mà người dùng là thành viên

  Scenario: Client tự động kết nối lại khi mất kết nối WebSocket
    Given Người dùng đang xem Board "Dự án FlowBoard" và đã kết nối WebSocket thành công
    When Kết nối WebSocket bị mất (ví dụ: do sự cố mạng, máy chủ)
    Then Client tự động cố gắng kết nối lại sau một khoảng thời gian chờ tăng dần (backoff)
    And Khi kết nối lại thành công, dữ liệu hiển thị vẫn nhất quán với trạng thái hiện tại của Board

  Scenario: Mở cùng một Board trên hai trình duyệt khác nhau và các thay đổi được đồng bộ
    Given Người dùng "User A" đang mở Board "Dự án FlowBoard" trên Trình duyệt A
    And Người dùng "User A" đang mở Board "Dự án FlowBoard" trên Trình duyệt B
    When "User A" kéo thẻ ở Trình duyệt A
    Then Thẻ được cập nhật ngay lập tức ở Trình duyệt B
    And Khi tải lại trang (F5) cả hai trình duyệt, dữ liệu vẫn giữ nguyên trạng thái đã đồng bộ
    And Không có lỗi mạng hoặc hành vi lạ nào giữa hai trình duyệt.
