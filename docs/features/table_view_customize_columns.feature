Feature: Tùy chỉnh (Ẩn/Hiện) các cột trên Table View
  Để tập trung vào những thông tin quan trọng
  Với tư cách là người dùng
  Tôi muốn có thể ẩn hoặc hiện các cột khác nhau trong Table View

  Scenario: Ẩn một cột khỏi Table View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Cột "Người được gán" đang hiển thị
    When Người dùng mở cài đặt tùy chỉnh cột
    And Bỏ chọn cột "Người được gán"
    And Nhấn "Áp dụng"
    Then Cột "Người được gán" không còn hiển thị trong Table View

  Scenario: Hiển thị một cột đã bị ẩn trong Table View
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Cột "Mô tả" đang bị ẩn
    When Người dùng mở cài đặt tùy chỉnh cột
    And Chọn cột "Mô tả"
    And Nhấn "Áp dụng"
    Then Cột "Mô tả" hiển thị lại trong Table View

  Scenario: Các tùy chỉnh cột được lưu và áp dụng cho phiên làm việc tiếp theo
    Given Người dùng đã ẩn cột "Người được gán" trong Table View
    When Người dùng rời khỏi bảng và quay lại hoặc tải lại trang
    Then Cột "Người được gán" vẫn không hiển thị trong Table View
    And Các cài đặt tùy chỉnh cột trước đó được duy trì

  # --- Tình huống biên ---
  Scenario: Ngăn chặn ẩn tất cả các cột bắt buộc
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Cột "Tên thẻ" là cột bắt buộc không thể ẩn
    When Người dùng mở cài đặt tùy chỉnh cột
    And Cố gắng bỏ chọn tất cả các cột (bao gồm cả "Tên thẻ")
    Then Hệ thống ngăn chặn thao tác
    And Hiển thị thông báo lỗi "Phải có ít nhất một cột hiển thị trong Table View"
    And Cột "Tên thẻ" vẫn hiển thị

  Scenario: Xử lý lỗi hệ thống khi lưu tùy chỉnh cột
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Hệ thống gặp lỗi khi lưu tùy chỉnh của người dùng (ví dụ: API trả về lỗi 500)
    When Người dùng thay đổi tùy chỉnh cột (ví dụ: ẩn cột "Hạn chót")
    And Nhấn "Áp dụng"
    Then Hệ thống hiển thị thông báo lỗi "Không thể lưu tùy chỉnh. Vui lòng thử lại sau."
    And Tùy chỉnh cột không được áp dụng (cột "Hạn chót" vẫn hiển thị)