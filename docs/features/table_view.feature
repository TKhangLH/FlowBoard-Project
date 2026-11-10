Feature: Giao diện Table View hiển thị danh sách thẻ
  Để xem và quản lý thẻ công việc dưới dạng bảng dữ liệu
  Với tư cách là người dùng
  Tôi muốn có một giao diện dạng bảng để hiển thị các thẻ

  Scenario: Chuyển đổi sang Table View và hiển thị dữ liệu thẻ
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    When Người dùng chọn tùy chọn "Table View"
    Then Giao diện chuyển sang chế độ bảng
    And Trang thẻ đầu tiên của API được hiển thị dưới dạng hàng dữ liệu theo thứ tự API
    And Các cột mặc định "Tên thẻ", "List", "Người được gán", "Hạn chót", "Nhãn" được hiển thị

  Scenario: Hiển thị đúng thông tin của thẻ trong các cột
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ "Thiết kế UI đăng nhập" với các thông tin:
      | Thuộc tính       | Giá trị                  |
      | Tiêu đề          | Thiết kế UI đăng nhập    |
      | List             | Cần làm                  |
      | Người được gán   | Nguyễn Văn A             |
      | Hạn chót         | 31/12/2026 17:00         |
      | Nhãn             | Ưu tiên (red), UI (blue) |
    Then Hàng của thẻ "Thiết kế UI đăng nhập" hiển thị các giá trị đúng trong từng cột tương ứng
    And Người được gán hiển thị fullName, Nhãn hiển thị name và color từ API
    And Hạn chót dùng cùng định dạng ngày giờ với Kanban

  # --- Tình huống biên ---
  Scenario: Hiển thị Table View khi Board không có thẻ nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Board "Dự án FlowBoard" không có bất kỳ thẻ nào
    When Người dùng truy cập Table View
    Then Bảng dữ liệu thẻ hiển thị thông báo "Không có thẻ nào để hiển thị"
    And Không có hàng dữ liệu thẻ nào xuất hiện

  Scenario: Hiển thị thẻ với các trường tùy chọn bị thiếu
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ "Thẻ thiếu thông tin" không có người được gán, hạn chót và nhãn
    When Người dùng xem Table View
    Then Hàng của thẻ "Thẻ thiếu thông tin" hiển thị cột "Người được gán" là "—"
    And Hàng của thẻ "Thẻ thiếu thông tin" hiển thị cột "Hạn chót" là "—"
    And Hàng của thẻ "Thẻ thiếu thông tin" hiển thị cột "Nhãn" là "—"

  Scenario: Hiển thị thẻ có tiêu đề quá dài
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có một thẻ với tiêu đề "Đây là một tiêu đề thẻ rất rất dài để kiểm tra cách giao diện Table View xử lý khi nội dung vượt quá chiều rộng của cột"
    When Người dùng xem Table View
    Then Tiêu đề thẻ được hiển thị dưới dạng rút gọn (ví dụ: "Đây là một tiêu đề..."), có tooltip hiển thị toàn bộ
    And Có thể xem toàn bộ tiêu đề khi focus bằng bàn phím
    And Cuộn ngang xuất hiện khi khung xem hẹp hơn bảng

  Scenario: Tải thêm theo nextOffset và giữ thứ tự API
    Given Trang đầu gọi GET /api/boards/:boardId/cards?limit=50&offset=0 với Bearer token hiện có
    And Phản hồi hợp lệ theo contract Zod { data: { cards, nextOffset } }
    And nextOffset là 73
    When Người dùng bấm "Tải thêm"
    Then Gửi offset=73 và limit=50, không gửi sort, filter hoặc group
    And Nút tải bị vô hiệu hóa khi đang tải để chặn bấm lặp
    And Nối mọi hàng mới theo thứ tự API, bỏ ID trùng, không cắt trang ở FE
    And Ẩn nút tải khi nextOffset là null

  Scenario: Lỗi tải thêm và thử lại
    Given Đã hiển thị trang đầu và nextOffset là 73
    When Tải thêm thất bại
    Then Giữ nguyên các hàng đã có và hiển thị lỗi cùng nút "Thử lại"
    When Người dùng bấm "Thử lại"
    Then Gửi lại offset=73

  Scenario: Phân biệt đang tải, lỗi ban đầu và Board rỗng
    Given Người dùng vừa mở Table View
    Then Hiển thị trạng thái "Đang tải thẻ…", chưa thông báo Board rỗng
    When Yêu cầu thất bại hoặc phản hồi không đúng contract
    Then Hiển thị lỗi cùng nút "Thử lại", không thông báo Board rỗng
    When Thử lại thành công trả cards rỗng và nextOffset là null
    Then Hiển thị "Không có thẻ nào để hiển thị" và không hiển thị nút tải

  Scenario: Đổi Board trong khi tải
    Given Table View của Board A đã có dữ liệu và đang tải thêm
    When Người dùng chuyển sang Board B
    Then Xóa ngay hàng cũ, tải Board B với offset=0
    And Bỏ qua cả phản hồi thành công và lỗi đến muộn của Board A
