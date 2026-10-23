Feature: Di chuyển Card giữa các cột
Là người dùng FlowBoard
Tôi muốn di chuyển Card sang cột khác trong bảng
Để cập nhật tiến độ công việc

Scenario: Di chuyển Card sang cột khác thành công
Given người dùng đang mở một bảng có Card "Hoàn thiện giao diện đăng nhập" trong cột "To Do"
When người dùng kéo Card "Hoàn thiện giao diện đăng nhập" sang cột "In Progress"
Then Card "Hoàn thiện giao diện đăng nhập" hiển thị trong cột "In Progress"
And Card không còn hiển thị trong cột "To Do"

Scenario: Card giữ nguyên vị trí khi thả ra ngoài vùng cột
Given người dùng đang mở một bảng có Card "Hoàn thiện giao diện đăng nhập" trong cột "To Do"
When người dùng kéo Card "Hoàn thiện giao diện đăng nhập" và thả ra ngoài các cột
Then Card "Hoàn thiện giao diện đăng nhập" vẫn hiển thị trong cột "To Do"

Scenario: Card vẫn ở cột mới sau khi tải lại bảng
Given người dùng đang mở một bảng có Card "Kiểm thử luồng di chuyển" trong cột "To Do"
When người dùng kéo Card "Kiểm thử luồng di chuyển" sang cột "Done"
And tải lại bảng
Then Card "Kiểm thử luồng di chuyển" vẫn hiển thị trong cột "Done"
