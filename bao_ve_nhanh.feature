Feature: Bảo vệ nhánh và Tự động triển khai (CI/CD)Scenario: Cho phép gộp mã và tự động deploy lên Staging khi đủ điều kiện
Given một Pull Request (PR) đang mở để gộp mã vào nhánh "main"   
And PR này đã có ít nhất 1 lượt review chấp thuận từ người khác   
And hệ thống CI chạy tự động các bước (lint, type-check, test, build) đều báo "xanh" (pass)
When người dùng thực hiện lệnh gộp (merge) PR   
Then mã nguồn được gộp thành công vào nhánh "main"      
And hệ thống GitHub Actions tự động build image Docker kiến trúc arm64 và deploy lên môi trường Staging