  # API request/response contract and FE integration status: ../api-contract.md
Feature: Quản lý Nhãn (Labels) cho thẻ
  Để phân loại nhanh và nhận diện trực quan loại công việc
  Với tư cách là một thành viên
  Tôi muốn gán các nhãn màu sắc vào thẻ

  Scenario: Tạo nhãn mới trong Board
    Given Người dùng đang xem bảng "Dự án FlowBoard" với quyền chỉnh sửa
    When Người dùng chọn tùy chọn "Quản lý nhãn"
    And Nhấn nút "Tạo nhãn mới"
    And Nhập tên nhãn là "Bug"
    And Chọn màu sắc là "Đỏ"
    And Nhấn "Lưu"
    Then Nhãn "Bug" với màu "Đỏ" được tạo thành công và hiển thị trong danh sách nhãn của Board

  Scenario: Chỉnh sửa nhãn hiện có
    Given Người dùng đang xem bảng "Dự án FlowBoard" có nhãn "Bug" màu "Đỏ"
    When Người dùng chọn tùy chọn "Quản lý nhãn"
    And Chọn chỉnh sửa nhãn "Bug"
    And Thay đổi tên thành "Lỗi" và màu sắc thành "Cam"
    And Nhấn "Lưu"
    Then Nhãn "Bug" được cập nhật thành "Lỗi" với màu "Cam"

  Scenario: Xóa một nhãn khỏi Board
    Given Người dùng đang xem bảng "Dự án FlowBoard" có nhãn "Lỗi" màu "Cam"
    When Người dùng chọn tùy chọn "Quản lý nhãn"
    And Chọn xóa nhãn "Lỗi"
    And Xác nhận xóa
    Then Nhãn "Lỗi" không còn hiển thị trong danh sách nhãn của Board

  Scenario: Gán một nhãn vào thẻ
    Given Người dùng đang xem thẻ "Thiết kế giao diện Đăng nhập" trong "Dự án FlowBoard"
    And Nhãn "Feature" với màu "Xanh lá" đã tồn tại trong Board
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thêm nhãn"
    And Chọn nhãn "Feature"
    Then Nhãn "Feature" với màu "Xanh lá" được hiển thị trên thẻ "Thiết kế giao diện Đăng nhập"
    And Nhãn cũng hiển thị trên giao diện Kanban bên ngoài

  Scenario: Gán nhiều nhãn vào thẻ
    Given Người dùng đang xem thẻ "Thiết kế giao diện Đăng nhập" trong "Dự án FlowBoard"
    And Các nhãn "Feature" và "Urgent" đã tồn tại trong Board
    When Người dùng mở chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    And Chọn tùy chọn "Thêm nhãn"
    And Chọn nhãn "Feature"
    And Chọn nhãn "Urgent"
    Then Cả hai nhãn "Feature" và "Urgent" được hiển thị trên thẻ "Thiết kế giao diện Đăng nhập"
    And Các nhãn cũng hiển thị trên giao diện Kanban bên ngoài

  Scenario: Hiển thị nhãn trên giao diện Kanban và Modal chi tiết thẻ
    Given Thẻ "Thiết kế giao diện Đăng nhập" đã được gán nhãn "Bug" màu "Đỏ"
    When Người dùng xem bảng Kanban
    Then Nhãn "Bug" với màu "Đỏ" hiển thị trên thẻ "Thiết kế giao diện Đăng nhập" ở giao diện Kanban
    When Người dùng mở Modal chi tiết thẻ "Thiết kế giao diện Đăng nhập"
    Then Nhãn "Bug" với màu "Đỏ" cũng hiển thị trong Modal chi tiết thẻ
