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
    And Khi người dùng tham gia phòng bảng, máy chủ kiểm tra quyền đọc của bảng đó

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

  Scenario: Tạo danh sách mới hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    When "User A" tạo danh sách mới "Đã kiểm thử"
    Then Danh sách "Đã kiểm thử" xuất hiện ngay lập tức trên trình duyệt của "User B" mà không cần tải lại trang

  Scenario: Cập nhật tên danh sách hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    When "User A" đổi tên danh sách "Cần làm" thành "Việc chờ xử lý"
    Then Tên danh sách đổi thành "Việc chờ xử lý" ngay lập tức trên trình duyệt của "User B"

  Scenario: Xóa danh sách hiển thị realtime cho tất cả người dùng trong Board
    Given Người dùng "User A" và "User B" đang xem Board "Dự án FlowBoard" trên các trình duyệt khác nhau
    When "User A" xóa danh sách "Đã hoàn thành"
    Then Danh sách "Đã hoàn thành" biến mất ngay lập tức khỏi Board trên trình duyệt của "User B"

  Scenario: Người dùng thao tác không bị nhận lại sự kiện của chính mình (Sender Exclusion)
    Given Người dùng "User A" đang thao tác trên Board "Dự án FlowBoard"
    When "User A" cập nhật tiêu đề thẻ "Thiết kế UI đăng nhập"
    Then Giao diện của "User A" không bị chớp giật hoặc lặp lại sự kiện đồng bộ do chính mình tạo ra

  Scenario: Từ chối kết nối WebSocket khi token không hợp lệ hoặc hết hạn
    Given Một kết nối WebSocket gửi kèm token không hợp lệ hoặc đã hết hạn
    When Kết nối gửi yêu cầu bắt tay (handshake) đến WebSocket gateway
    Then Hệ thống từ chối yêu cầu kết nối
    And Máy chủ trả HTTP 401 trước khi nâng cấp kết nối

  Scenario: Người dùng không nhận được sự kiện từ Board mà mình không có quyền truy cập
    Given Người dùng "User C" không phải là thành viên của Board "Dự án FlowBoard"
    When "User C" gửi yêu cầu tham gia room của Board "Dự án FlowBoard"
    Then Hệ thống từ chối yêu cầu tham gia room
    And "User C" không nhận được bất kỳ sự kiện nào từ Board này

  Scenario: Từ chối kết nối WebSocket từ nguồn gốc không được phép (Origin Check)
    Given Một kết nối WebSocket đến từ một tên miền không nằm trong danh sách cho phép (không phải Vercel hoặc môi trường nội bộ)
    When Yêu cầu kết nối gửi đến WebSocket gateway
    Then Hệ thống từ chối kết nối dựa trên kiểm tra header Origin

  Scenario: Tự động đồng bộ lại dữ liệu mới nhất sau khi khôi phục kết nối (Re-sync)
    Given Người dùng "User B" đang mở Board "Dự án FlowBoard" và bị mất kết nối mạng
    When Trong thời gian "User B" ngoại tuyến, "User A" tạo thêm thẻ "Viết tài liệu API"
    And Kết nối mạng của "User B" được khôi phục thành công
    Then Trình duyệt của "User B" tự động lấy lại trạng thái mới nhất từ hệ thống
    And Thẻ "Viết tài liệu API" hiển thị đầy đủ trên màn hình của "User B"


  Scenario: Tạo thẻ có hạn chót từ Lịch và đồng bộ sang Kanban
    Given A có quyền tạo thẻ và đang mở Lịch
    And B đang mở Kanban của cùng bảng
    When A tạo một thẻ với danh sách đích và hạn chót
    Then B thấy đúng một thẻ mới trong danh sách đích với hạn chót đã lưu
    And Lịch hiển thị thẻ tại ngày tương ứng

  Scenario: Lưu trữ và khôi phục thẻ từ một phiên khác
    Given A và B đang mở cùng bảng
    When A lưu trữ một thẻ
    Then B thấy thẻ rời danh sách đang hoạt động và xuất hiện trong kho lưu trữ
    When A khôi phục thẻ
    Then B thấy thẻ trở lại danh sách đang hoạt động

  Scenario: Ảnh đại diện người phụ trách cập nhật khi đổi hoặc gỡ ảnh
    Given A được gán vào một thẻ mà B đang xem
    When A lưu ảnh đại diện mới
    Then B thấy ảnh mới trên thẻ
    When A gỡ ảnh đại diện
    Then B thấy ký hiệu tên thay cho ảnh trên cùng thẻ

  Scenario: Đồng bộ sự kiện giữa hai tiến trình API
    Given A và B đã vào cùng phòng bảng trên hai tiến trình API đang lắng nghe cùng PostgreSQL
    When A tạo một thẻ
    Then B nhận sự kiện tạo thẻ và thấy thẻ xuất hiện một lần

  Scenario: Sao chép thẻ vào bảng đang được một phiên khác mở
    Given A có quyền đọc thẻ nguồn và tạo thẻ trên bảng đích
    And B đang mở bảng đích
    When A sao chép thẻ vào giữa hai thẻ đã có
    Then B thấy đúng một bản sao có ID riêng tại vị trí đã chọn
    And Thẻ nguồn vẫn nằm ở vị trí cũ

  Scenario: Cập nhật trạng thái thông báo trên các phiên của người nhận
    Given B mở hai phiên của cùng một tài khoản
    And C đang đăng nhập bằng một tài khoản khác
    When A gán B làm người phụ trách thẻ
    Then Hai phiên của B nhận thông báo mới
    And C không nhận thông báo dành cho B
    When B xóa thông báo ở một phiên
    Then Phiên còn lại cập nhật danh sách và số thông báo chưa đọc
