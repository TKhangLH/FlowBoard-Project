Scenario: Chặn gộp mã khi hệ thống CI báo lỗi
Given một Pull Request đang mở trên hệ thống   
And hệ thống CI chạy kiểm thử và báo "đỏ" (có test fail)   
When người dùng cố gắng gộp (merge) PR vào nhánh "main"   
Then hệ thống chặn hành động gộp mã do vi phạm luật bảo vệ nhánh   