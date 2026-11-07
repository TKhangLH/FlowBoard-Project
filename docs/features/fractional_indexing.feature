Feature: Fractional Indexing cho vị trí thẻ
  Để duy trì thứ tự thẻ ổn định sau khi kéo thả và tải lại trang
  Với tư cách là một kỹ sư Backend
  Tôi muốn áp dụng thuật toán Fractional Indexing để quản lý vị trí thẻ

  Scenario: Cập nhật vị trí thẻ bằng Fractional Indexing khi kéo thả giữa các List
    Given Hệ thống đã áp dụng Fractional Indexing để quản lý vị trí thẻ
    And Bảng "Dự án FlowBoard" có cột "Cần làm" và "Đang thực hiện"
    And Thẻ "Thiết kế giao diện Đăng nhập" nằm trong cột "Cần làm" với position "a"
    When Người dùng kéo thẻ "Thiết kế giao diện Đăng nhập" từ cột "Cần làm"
    And Thả thẻ đó vào cột "Đang thực hiện"
    Then API chỉ gọi update cho thẻ "Thiết kế giao diện Đăng nhập" với một chuỗi position mới (ví dụ: "m")

  Scenario: Cập nhật vị trí thẻ bằng Fractional Indexing khi kéo thả trong cùng một List
    Given Hệ thống đã áp dụng Fractional Indexing để quản lý vị trí thẻ
    And Cột "Cần làm" chứa các thẻ theo thứ tự: "Thiết kế giao diện Đăng nhập" (pos: "a"), "Viết API Đăng ký" (pos: "c")
    When Người dùng kéo thẻ "Viết API Đăng ký"
    And Thả thẻ đó lên trên thẻ "Thiết kế giao diện Đăng nhập" trong cùng cột "Cần làm"
    Then API chỉ gọi update cho thẻ "Viết API Đăng ký" với một chuỗi position mới (ví dụ: "0b")

  Scenario: Thứ tự thẻ được giữ nguyên sau khi tải lại trang (F5)
    Given Người dùng đã sắp xếp lại các thẻ trên bảng "Dự án FlowBoard"
    When Người dùng tải lại trang (F5)
    Then Danh sách thẻ hiển thị chính xác theo thứ tự đã được kéo thả trước đó

  Scenario: Chèn thẻ trước khóa vị trí nhỏ nhất "a0"
    Given Cột "Cần làm" có thẻ đầu tiên với position "a0"
    When Người dùng kéo một thẻ khác lên trước thẻ đó
    Then Hệ thống tạo một khóa fractional hợp lệ nhỏ hơn "a0" (ví dụ: "Zz")
    And API chấp nhận và lưu position mới mà không cập nhật lại position của thẻ khác

  Scenario: Xử lý tình huống biên khi chuỗi position bị tràn hoặc quá dài
    Given Hệ thống đã áp dụng Fractional Indexing để quản lý vị trí thẻ
    And Có một trường hợp mà thuật toán Fractional Indexing tạo ra chuỗi position quá dài hoặc gần tràn
    When Hệ thống cố gắng lưu chuỗi position đó
    Then Hệ thống phải xử lý thành công (ví dụ: tái cân bằng, tái tạo lại index một cách an toàn) mà không gây lỗi hoặc mất dữ liệu
