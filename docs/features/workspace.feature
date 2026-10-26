  # --- PBI-007: TẠO VÀ QUẢN LÝ WORKSPACE ---
Feature: Quản lý Workspace (Không gian làm việc)
  Là một người dùng
  Tôi muốn tạo và quản lý Workspace
  Để gom nhóm các bảng công việc (Board) của đội ngũ vào chung một không gian

  Scenario: Tạo Workspace mới thành công và được cấp quyền Admin
    Given Người dùng đã đăng nhập vào hệ thống
    And Đang ở màn hình danh sách Workspace
    When Người dùng nhập Tên Workspace là "Dự án Agile"
    And Nhập Mô tả là "Không gian làm việc nhóm FlowBoard"
    And Nhấn nút "Tạo Workspace"
    Then Hệ thống lưu Workspace mới vào cơ sở dữ liệu thành công
    And Trả về thông tin Workspace vừa tạo với mã trạng thái 201 Created
    And Người dùng tự động được gán vai trò "Admin" của Workspace này

  Scenario: Tạo Workspace thất bại do bỏ trống Tên (Validate bằng Zod)
    Given Người dùng đã đăng nhập vào hệ thống
    And Đang ở form tạo Workspace
    When Người dùng để trống trường Tên Workspace
    And Nhấn nút "Tạo Workspace"
    Then Hệ thống chặn thao tác gửi API
    And Hiển thị thông báo lỗi "Tên Workspace không được để trống" tại ô nhập liệu

  Scenario: Tạo Workspace thất bại do Tên chứa ký tự đặc biệt (Validate bằng Zod)
    Given Người dùng đã đăng nhập vào hệ thống
    And Đang ở form tạo Workspace
    When Người dùng nhập Tên Workspace là "FlowBoard @#$%"
    And Nhấn nút "Tạo Workspace"
    Then Hệ thống chặn thao tác gửi API
    And Hiển thị thông báo lỗi "Tên Workspace không được chứa ký tự đặc biệt"

  Scenario: Hiển thị danh sách Workspace
    Given Người dùng đã đăng nhập thành công
    When Người dùng truy cập vào trang chủ (Dashboard)
    Then Hệ thống gọi API lấy danh sách Workspace
    And Hiển thị tất cả các Workspace mà người dùng đó đang là thành viên hoặc Admin
    