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
    Then Cột "Đang thực hiện" và toàn bộ thẻ bên trong bị xóa khỏi hệ thống

  # --- PBI-011: QUẢN LÝ CARD (THẺ CÔNG VIỆC) ---
  Scenario: Tạo nhanh thẻ công việc mới vào cuối danh sách
    Given Người dùng đang xem bảng có cột "Backlog"
    When Người dùng nhấn "Thêm thẻ" ở dưới cùng của cột "Backlog"
    And Nhập tiêu đề thẻ là "Thiết kế giao diện Đăng nhập"
    And Nhấn Enter
    Then Thẻ "Thiết kế giao diện Đăng nhập" được tạo thành công
    And Thẻ tự động xuất hiện ở vị trí cuối cùng trong cột "Backlog"

  Scenario: Tạo thẻ thất bại do tiêu đề trống (Validate bằng Zod)
    Given Người dùng đang mở form "Thêm thẻ" ở cột "Backlog"
    When Người dùng để trống tiêu đề thẻ
    And Nhấn Enter hoặc nút "Thêm"
    Then Hệ thống chặn thao tác gửi API
    And Hiển thị thông báo lỗi "Tiêu đề thẻ không được để trống"