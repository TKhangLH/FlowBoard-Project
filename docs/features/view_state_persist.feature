Feature: Lưu trạng thái cấu hình View của người dùng
  Để người dùng không phải cài đặt lại cấu hình View mỗi lần tải lại trang
  Với tư cách là một người dùng
  Tôi muốn hệ thống nhớ các tùy chọn hiển thị và sắp xếp của tôi

  Scenario: Duy trì View đã chọn sau khi tải lại trang
    Given Người dùng đã chọn "Table View" trên bảng "Dự án FlowBoard"
    When Người dùng tải lại trang hoặc đóng/mở lại trình duyệt
    Then Bảng "Dự án FlowBoard" vẫn hiển thị ở "Table View"

  Scenario: Duy trì cài đặt cột tùy chỉnh trong Table View
    Given Người dùng đang xem "Table View" trên bảng "Dự án FlowBoard"
    And Người dùng đã ẩn cột "Người được gán" và hiện cột "Mô tả"
    When Người dùng tải lại trang hoặc đóng/mở lại trình duyệt
    Then "Table View" của bảng "Dự án FlowBoard" vẫn hiển thị mà không có cột "Người được gán" và có cột "Mô tả"

  Scenario: Duy trì cài đặt sắp xếp, lọc và gom nhóm
    Given Người dùng đang xem "Table View" trên bảng "Dự án FlowBoard"
    And Đã áp dụng sắp xếp theo "Hạn chót tăng dần"
    And Đã áp dụng lọc theo "Người được gán là Nguyễn Văn A"
    And Đã áp dụng gom nhóm theo "List"
    When Người dùng tải lại trang hoặc đóng/mở lại trình duyệt
    Then Các cài đặt sắp xếp, lọc và gom nhóm vẫn được áp dụng trên "Table View" của bảng "Dự án FlowBoard"

  Scenario: Cài đặt được lưu riêng cho từng Board và từng người dùng
    Given Người dùng "Nguyễn Văn A" có cài đặt View riêng cho "Board A" và "Board B"
    And Người dùng "Trần Thị B" có cài đặt View riêng cho "Board A"
    When "Nguyễn Văn A" xem "Board A"
    Then Cài đặt View của "Nguyễn Văn A" cho "Board A" được áp dụng
    When "Nguyễn Văn A" chuyển sang "Board B"
    Then Cài đặt View của "Nguyễn Văn A" cho "Board B" được áp dụng
    When "Trần Thị B" xem "Board A"
    Then Cài đặt View của "Trần Thị B" cho "Board A" được áp dụng
    And Cài đặt của "Nguyễn Văn A" không ảnh hưởng đến "Trần Thị B"

  # --- Tình huống biên ---
  Scenario: Đặt lại cài đặt View về mặc định
    Given Người dùng đã có các cài đặt tùy chỉnh cho "Table View" trên bảng "Dự án FlowBoard"
    When Người dùng nhấn nút "Đặt lại mặc định"
    Then Tất cả cài đặt (View đã chọn, cột, sắp xếp, lọc, gom nhóm) cho bảng đó được khôi phục về trạng thái mặc định
    And Thay đổi này được lưu lại cho phiên làm việc tiếp theo

  Scenario: Xử lý dữ liệu cấu hình bị hỏng hoặc không hợp lệ
    Given Người dùng có dữ liệu cấu hình View đã lưu bị hỏng hoặc không hợp lệ trong local storage
    When Người dùng truy cập một Board
    Then Hệ thống phát hiện dữ liệu hỏng
    And Tự động quay về cấu hình View mặc định cho Board đó
    And Ghi log lỗi để điều tra (nếu cần)
    And Không gây lỗi hoặc treo ứng dụng
  Scenario: Đồng bộ cấu hình cá nhân giữa hai phiên
    Given A và B mở cùng bảng bằng cùng một tài khoản
    And C mở cùng bảng bằng tài khoản khác
    When A áp dụng cấu hình cột ẩn của Bảng dữ liệu
    Then B thấy cột được ẩn khi máy chủ đã lưu cấu hình
    And C vẫn dùng cấu hình cột của tài khoản C
