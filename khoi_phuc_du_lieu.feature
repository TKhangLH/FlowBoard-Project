Feature: Giám sát trạng thái máy chủScenario: Gửi cảnh báo khi máy chủ ngừng phản hồi
Given hệ thống FlowBoard đang hoạt động và cung cấp endpoint "/healthz"   
When dịch vụ UptimeRobot gọi kiểm tra định kỳ mỗi 5 phút nhưng không nhận được mã phản hồi hợp lệ   
Then hệ thống giám sát ghi nhận trạng thái lỗi   
And tự động gửi email cảnh báo sự cố đến đội ngũ quản trị 