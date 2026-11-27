Feature: Tìm kiếm toàn hệ thống
  Với tư cách là thành viên FlowBoard
  Tôi muốn tìm Board và thẻ từ thanh Header bằng từ khóa tiếng Việt có dấu hoặc không dấu
  Để mở đúng Board hoặc thẻ trong phạm vi mình có quyền truy cập.

  Scenario: Tìm theo chuỗi con tiếng Việt
    Given Người dùng có quyền truy cập Board "Thiết kế sản phẩm"
    And Board có thẻ "Thiết kế giao diện Đăng nhập" trong List "Cần làm"
    And thẻ "Kiểm thử" có mô tả "Đăng nhập bằng email"
    When Người dùng tìm "THIET KE"
    Then kết quả có Board "Thiết kế sản phẩm" và thẻ "Thiết kế giao diện Đăng nhập" trong hai nhóm tương ứng
    When Người dùng tìm "dang nhap"
    Then kết quả có thẻ "Thiết kế giao diện Đăng nhập" khớp theo tiêu đề và thẻ "Kiểm thử" khớp theo mô tả
    And mỗi kết quả thẻ hiển thị tên Board và List chứa thẻ
    And nhóm Board không có kết quả vì tên Board không chứa từ khóa

  Scenario: Phân trang chung và lọc theo loại hoặc Board
    Given Có 1 Board và 25 thẻ đang hoạt động mà người dùng được phép truy cập và khớp từ khóa
    When Client gọi GET /api/search với từ khóa, type=all, page=1 và limit=20
    Then API trả 20 kết quả đầu, tổng 26 kết quả và 2 trang
    When Client yêu cầu trang 2 với cùng từ khóa và bộ lọc
    Then API trả 6 kết quả còn lại
    When Client lọc type=board hoặc type=card
    Then API chỉ trả kết quả thuộc loại được chọn
    When Client cung cấp boardId hợp lệ mà người dùng có quyền truy cập
    Then API giới hạn kết quả và tổng số trong Board đó

  Scenario: Chỉ tìm trong Board có quyền truy cập và dữ liệu đang hoạt động
    Given Người dùng là thành viên của Workspace và các Board A và B
    And mỗi Board có một thẻ đang hoạt động khớp từ khóa
    And tên Board A và Board B không khớp từ khóa
    And có Board ngoài quyền, Board đã lưu trữ, List đã lưu trữ và thẻ đã lưu trữ cũng khớp từ khóa
    When Người dùng tìm bằng từ khóa đó
    Then kết quả chỉ gồm hai thẻ hoạt động thuộc Board A và Board B với tổng số là 2
    And kết quả không tiết lộ tên hay thông tin của Board ngoài quyền
    When Client lọc theo boardId ngoài quyền, đã lưu trữ hoặc không tồn tại
    Then API trả cùng một trang rỗng cho cả ba trường hợp

  Scenario: Kiểm tra từ khóa và tìm ký tự đặc biệt theo nghĩa đen
    Given Người dùng đã đăng nhập
    When Người dùng nhập toàn khoảng trắng hoặc dưới 2 ký tự sau khi bỏ khoảng trắng hai đầu
    Then Header hiển thị hướng dẫn và không gửi yêu cầu tìm kiếm
    When Client gọi API trực tiếp với từ khóa không hợp lệ
    Then API trả 400
    When Client gửi từ khóa hợp lệ chứa ký tự %, _ hoặc dấu gạch chéo ngược
    Then API tìm các ký tự đó theo nghĩa đen

  Scenario: Mở tìm kiếm bằng phím tắt và chọn kết quả
    Given Người dùng đã đăng nhập và đang ở trang có Header
    When Người dùng gõ "/" trong một ô nhập khác
    Then phím "/" giữ hành vi nhập văn bản và không mở tìm kiếm
    When Người dùng nhấn Ctrl+K hoặc Cmd+K, kể cả khi đang ở một ô nhập khác
    Then ô tìm kiếm mở và nhận focus
    When Người dùng nhấn phím "/" ngoài vùng nhập liệu
    Then ô tìm kiếm cũng mở và nhận focus
    When Người dùng gõ từ khóa hợp lệ
    Then Header đợi người dùng ngừng gõ trong khoảng debounce rồi gửi yêu cầu
    And hiển thị trạng thái đang tìm trong lúc chờ phản hồi
    When Người dùng chọn kết quả bằng phím mũi tên rồi nhấn Enter hoặc bấm vào kết quả
    Then ứng dụng mở đúng Board hoặc thẻ đã chọn
    When Người dùng nhấn Esc trong ô tìm kiếm
    Then danh sách kết quả đóng lại

  Scenario: Hiển thị kết quả rỗng và cho phép thử lại khi lỗi
    Given Người dùng đã mở ô tìm kiếm
    When API trả về danh sách rỗng cho một từ khóa hợp lệ
    Then Header thông báo không tìm thấy kết quả
    When API tìm kiếm trả lỗi
    Then Header hiển thị thông báo lỗi và nút thử lại
    When Người dùng chọn thử lại
    Then Header gửi lại yêu cầu tìm kiếm với cùng từ khóa

  Scenario: Ẩn tính năng tìm kiếm theo cấu hình phát hành
    Given tính năng tìm kiếm trên Header đã được tắt trong cấu hình FE
    When Người dùng đăng nhập và mở trang có Header
    Then Header không hiển thị ô tìm kiếm
    And các phím tắt tìm kiếm không mở ô tìm kiếm hoặc gửi yêu cầu
