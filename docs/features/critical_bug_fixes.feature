Feature: Xử lý dứt điểm các lỗi Critical/High tồn đọng
  Để đảm bảo phiên bản phát hành Production ổn định và mượt mà
  Với tư cách là đội ngũ phát triển FlowBoard
  Tôi muốn khắc phục dứt điểm các lỗi nghiêm trọng và tối ưu hiệu năng sau khi thử tải

  Scenario: Tối ưu hiệu năng Backend bằng Index Database và Connection Pool
    Given Hệ thống Backend đang hoạt động
    When Hệ thống áp dụng bổ sung index database và tinh chỉnh cấu hình connection pool dựa trên kết quả kiểm thử tải
    Then Hiệu năng truy vấn và xử lý yêu cầu được cải thiện đáng kể (ít nhất 20%)
    And Ứng dụng hoạt động ổn định dưới tải cao

  Scenario: Xử lý 100% các lỗi được gán Critical và High
    Given Danh sách các lỗi Critical và High tồn đọng đã được ghi nhận
    When Đội ngũ phát triển xử lý và triển khai fix cho tất cả các lỗi này
    Then Tất cả các lỗi Critical và High được giải quyết hoàn toàn
    And Không còn lỗi Critical hoặc High nào tồn tại sau khi phát hành

  Scenario: Kiểm tra hoạt động ổn định trên đa trình duyệt
    Given Ứng dụng FlowBoard đã được triển khai
    When Người dùng truy cập và sử dụng ứng dụng trên các trình duyệt phổ biến (Chrome, Firefox, Edge, Safari)
    Then Ứng dụng hoạt động ổn định, không có lỗi hiển thị hoặc chức năng bị hỏng trên bất kỳ trình duyệt nào

  Scenario: Đảm bảo giao diện responsive trên màn hình 360px và 1440px
    Given Ứng dụng FlowBoard đã được triển khai
    When Người dùng truy cập ứng dụng trên các thiết bị có độ rộng màn hình 360px (mobile)
    Then Giao diện hiển thị đúng, không bị vỡ bố cục, các phần tử có thể tương tác dễ dàng
    When Người dùng truy cập ứng dụng trên các thiết bị có độ rộng màn hình 1440px (desktop)
    Then Giao diện hiển thị đúng, tận dụng không gian màn hình hiệu quả, không có khoảng trắng thừa

  Scenario: Kiểm tra giao diện Light và Dark mode
    Given Ứng dụng FlowBoard đã được triển khai
    When Người dùng chuyển đổi giữa Light và Dark mode trong cài đặt
    Then Giao diện chuyển đổi mượt mà giữa hai chế độ
    And Tất cả các phần tử UI hiển thị đúng màu sắc và độ tương phản theo từng chế độ
    And Không có phần tử nào bị sai màu hoặc khó đọc
