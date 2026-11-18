  # API request/response contract and implementation gaps: ../api-contract.md
Feature: Quản lý Board, List và Card (Nền tảng tĩnh - Sprint 1)
  Để tổ chức công việc một cách trực quan
  Với tư cách là một người dùng thuộc Workspace
  Tôi muốn có thể tạo và quản lý cấu trúc tĩnh của Bảng, Danh sách và Thẻ công việc

  # --- PBI-008: TẠO VÀ CÀI ĐẶT BOARD ---
  Scenario: Tạo một Board mới liên kết với Workspace
    Given Người dùng đã đăng nhập và đang ở trong một Workspace
    When Người dùng chọn tùy chọn "Tạo bảng mới"
    And Nhập tên bảng là "FlowBoard MVP"
    And Nhấn nút "Tạo Bảng"
    Then Bảng "FlowBoard MVP" được tạo thành công và liên kết trực tiếp với Workspace hiện tại
    And Người dùng tự động được gán quyền Admin của Board này
    And Giao diện chuyển hướng vào bên trong bảng "FlowBoard MVP"

  # --- Edge Case: Trùng tên Board trong cùng Workspace ---
  Scenario: Tạo Board thất bại do trùng tên trong cùng Workspace
    Given Người dùng đã đăng nhập và đang ở trong Workspace "My Workspace"
    And Board "FlowBoard MVP" đã tồn tại trong "My Workspace"
    When Người dùng chọn tùy chọn "Tạo bảng mới"
    And Nhập tên bảng là "FlowBoard MVP"
    And Nhấn nút "Tạo Bảng"
    Then Hệ thống hiển thị thông báo lỗi "Tên bảng đã tồn tại trong Workspace này"
    And Board "FlowBoard MVP" thứ hai không được tạo

  # --- Edge Case: Tên Board không hợp lệ (chỉ khoảng trắng) ---
  Scenario: Tạo Board thất bại khi tên chỉ chứa khoảng trắng
    Given Người dùng đã đăng nhập và đang ở trong một Workspace
    When Người dùng chọn tùy chọn "Tạo bảng mới"
    And Nhập tên bảng là "   " (chỉ khoảng trắng)
    And Nhấn nút "Tạo Bảng"
    Then Hệ thống hiển thị thông báo lỗi "Tên bảng không được để trống hoặc chỉ chứa khoảng trắng"
    And Board mới không được tạo

  # --- Edge Case: Tên Board quá dài ---
  Scenario: Tạo Board thất bại khi tên quá dài
    Given Người dùng đã đăng nhập và đang ở trong một Workspace
    When Người dùng chọn tùy chọn "Tạo bảng mới"
    And Nhập tên bảng là "chuỗi ký tự dài hơn [BOARD_NAME_MAX_LENGTH] ký tự để kiểm tra giới hạn tên bảng này"
    And Nhấn nút "Tạo Bảng"
    Then Hệ thống hiển thị thông báo lỗi "Tên bảng quá dài, tối đa [BOARD_NAME_MAX_LENGTH] ký tự"
    And Board mới không được tạo

  # --- Edge Case: Xử lý lỗi hệ thống khi tạo Board ---
  Scenario: Xử lý lỗi hệ thống khi tạo Board mới
    Given Người dùng đã đăng nhập và đang ở trong một Workspace
    And Hệ thống đang gặp sự cố khi tạo Board (ví dụ: API trả về lỗi 500)
    When Người dùng chọn tùy chọn "Tạo bảng mới"
    And Nhập tên bảng là "Board gặp lỗi"
    And Nhấn nút "Tạo Bảng"
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau."
    And Board "Board gặp lỗi" không được tạo trên giao diện

  # --- PBI-010: QUẢN LÝ LIST (CỘT) ---
  Scenario: Thêm các List (cột) trạng thái vào Board
    Given Người dùng đang xem bảng "FlowBoard MVP"
    When Người dùng nhấn "Thêm danh sách" và nhập "Cần làm"
    And Nhấn "Thêm danh sách" và nhập "Đang thực hiện"
    Then Các cột "Cần làm" và "Đang thực hiện" hiển thị trên bảng theo đúng thứ tự vừa tạo

  Scenario: Đổi tên một List trực tiếp
    Given Người dùng đang xem bảng có cột "Cần làm"
    When Người dùng nhấp chuột vào tiêu đề cột "Cần làm"
    And Đổi tên thành "Backlog" và nhấn Enter
    Then Tên cột được cập nhật thành "Backlog" ngay lập tức mà không cần tải lại trang

  Scenario: Xóa List đang chứa thẻ công việc (Cảnh báo an toàn)
    Given Người dùng đang xem bảng có cột "Đang thực hiện" chứa ít nhất 1 thẻ công việc
    When Người dùng chọn tùy chọn "Xóa danh sách" cho cột "Đang thực hiện"
    Then Hệ thống hiển thị hộp thoại cảnh báo: "Danh sách này đang chứa thẻ. Bạn có chắc chắn muốn xóa toàn bộ không?"
    When Người dùng nhấn "Xác nhận xóa"
    Then Cột "Đang thực hiện" và toàn bộ thẻ cùng dữ liệu liên quan được xóa trong một transaction

  # --- Edge Case: Trùng tên List trong cùng Board ---
  Scenario: Tạo List thất bại do trùng tên trong cùng Board
    Given Người dùng đang xem bảng "FlowBoard MVP" có cột "Cần làm"
    When Người dùng nhấn "Thêm danh sách" và nhập "Cần làm"
    Then Hệ thống hiển thị thông báo lỗi "Tên danh sách đã tồn tại trong bảng này"
    And Cột "Cần làm" thứ hai không được tạo

  # --- Edge Case: Board đạt giới hạn số lượng List ---
  Scenario: Tạo List thất bại khi Board đã đạt giới hạn số lượng List
    Given Người dùng đang xem bảng "FlowBoard MVP" đã có 50 cột (giả định giới hạn)
    When Người dùng nhấn "Thêm danh sách" và nhập "List thứ 51"
    Then Hệ thống hiển thị thông báo lỗi "Bảng đã đạt số lượng danh sách tối đa"
    And Cột "List thứ 51" không được tạo

  # --- Edge Case: Tên List không hợp lệ (chỉ khoảng trắng) ---
  Scenario: Tạo List thất bại khi tên chỉ chứa khoảng trắng
    Given Người dùng đang xem bảng "FlowBoard MVP"
    When Người dùng nhấn "Thêm danh sách" và nhập "   " (chỉ khoảng trắng)
    Then Hệ thống hiển thị thông báo lỗi "Tên danh sách không được để trống hoặc chỉ chứa khoảng trắng"
    And Cột mới không được tạo

  # --- Edge Case: Đổi tên List thất bại khi tên mới chỉ chứa khoảng trắng ---
  Scenario: Đổi tên List thất bại khi tên mới chỉ chứa khoảng trắng
    Given Người dùng đang xem bảng có cột "Cần làm"
    When Người dùng nhấp chuột vào tiêu đề cột "Cần làm"
    And Đổi tên thành "   " và nhấn Enter
    Then Hệ thống hiển thị thông báo lỗi "Tên cột không được để trống hoặc chỉ chứa khoảng trắng"
    And Tên cột "Cần làm" không đổi

  # --- Edge Case: Tên List quá dài ---
  Scenario: Tạo List thất bại khi tên quá dài
    Given Người dùng đang xem bảng "FlowBoard MVP"
    When Người dùng nhấn "Thêm danh sách" và nhập "chuỗi ký tự dài hơn [LIST_NAME_MAX_LENGTH] ký tự để kiểm tra giới hạn tên danh sách này"
    Then Hệ thống hiển thị thông báo lỗi "Tên danh sách quá dài, tối đa [LIST_NAME_MAX_LENGTH] ký tự"
    And Cột mới không được tạo

  # --- Edge Case: Xử lý lỗi hệ thống khi đổi tên List ---
  Scenario: Xử lý lỗi hệ thống khi đổi tên List
    Given Người dùng đang xem bảng có cột "Cần làm"
    And Hệ thống đang gặp sự cố khi đổi tên List (ví dụ: API trả về lỗi 500)
    When Người dùng nhấp chuột vào tiêu đề cột "Cần làm"
    And Đổi tên thành "Backlog mới" và nhấn Enter
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau."
    And Tên cột vẫn là "Cần làm" trên giao diện

  # --- PBI-011: QUẢN LÝ CARD (THẺ CÔNG VIỆC) ---
  Scenario: Tạo nhanh thẻ công việc mới vào cuối danh sách
    Given Người dùng đang xem bảng có cột "Backlog"
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "Thiết kế giao diện Đăng nhập"
    And Nhấn phím Enter
    Then Thẻ "Thiết kế giao diện Đăng nhập" được tạo thành công
    And Thẻ tự động xuất hiện ở vị trí cuối cùng trong cột "Backlog"

  Scenario: Tạo thẻ thất bại do tiêu đề trống (Validate bằng Zod)
    Given Người dùng đang xem bảng có cột "Backlog"
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Để trống tiêu đề thẻ
    And Nhấn phím Enter
    Then Hệ thống hiển thị thông báo lỗi "Tiêu đề thẻ không được để trống"
    And Thẻ mới không được tạo trong cột "Backlog"

  # --- Edge Case: Tạo thẻ với tiêu đề chỉ chứa khoảng trắng ---
  Scenario: Tạo thẻ thất bại khi tiêu đề chỉ chứa khoảng trắng
    Given Người dùng đang xem bảng có cột "Backlog"
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "   " (chỉ khoảng trắng)
    And Nhấn phím Enter
    Then Hệ thống hiển thị thông báo lỗi "Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng"
    And Thẻ mới không được tạo trong cột "Backlog"

  # --- Edge Case: List đạt giới hạn số lượng Card ---
  Scenario: Tạo Card thất bại khi List đã đạt giới hạn số lượng Card
    Given Người dùng đang xem bảng có cột "Backlog" đã chứa [CARD_MAX_LIMIT] thẻ công việc (giả định giới hạn)
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "Thẻ thứ [CARD_MAX_LIMIT + 1]"
    And Nhấn phím Enter
    Then Hệ thống hiển thị thông báo lỗi "Danh sách đã đạt số lượng thẻ tối đa"
    And Thẻ "Thẻ thứ [CARD_MAX_LIMIT + 1]" không được tạo

  # --- Edge Case: Tiêu đề thẻ quá dài ---
  Scenario: Tạo thẻ thất bại khi tiêu đề quá dài
    Given Người dùng đang xem bảng có cột "Backlog"
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "chuỗi ký tự dài hơn [CARD_TITLE_MAX_LENGTH] ký tự để kiểm tra giới hạn tiêu đề thẻ này"
    And Nhấn phím Enter
    Then Hệ thống hiển thị thông báo lỗi "Tiêu đề thẻ quá dài, tối đa [CARD_TITLE_MAX_LENGTH] ký tự"
    And Thẻ mới không được tạo

  # --- Edge Case: Xử lý lỗi hệ thống khi tạo thẻ ---
  Scenario: Xử lý lỗi hệ thống khi tạo thẻ công việc mới
    Given Người dùng đang xem bảng có cột "Backlog"
    And Hệ thống đang gặp sự cố khi tạo thẻ công việc (ví dụ: API trả về lỗi 500)
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "Thẻ gặp lỗi"
    And Nhấn phím Enter
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau."
    And Thẻ "Thẻ gặp lỗi" không được tạo trên giao diện

  # --- Edge Case: Tạo thẻ trong một List rỗng ---
  Scenario: Tạo thẻ công việc mới vào một List rỗng
    Given Người dùng đang xem bảng có cột "Inbox" và cột này đang rỗng
    When Người dùng nhấn nút "Thêm thẻ" ở dưới cùng của cột "Inbox"
    And Nhập tiêu đề thẻ là "Thẻ đầu tiên"
    And Nhấn phím Enter
    Then Thẻ "Thẻ đầu tiên" được tạo thành công
    And Thẻ tự động xuất hiện ở vị trí đầu tiên (và cuối cùng) trong cột "Inbox"