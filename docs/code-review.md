# Rà soát chất lượng mã nguồn

Các luồng API chính đã tách route, kiểm tra dữ liệu, nghiệp vụ và repository. Bốn chế độ xem dùng chung dữ liệu thẻ và hộp thoại chi tiết. Các bộ kiểm thử quyền, lưu trữ và realtime bảo vệ các hành vi cần giữ khi chỉnh mã.

| Ưu tiên | Quan sát | Việc cần giải quyết |
| --- | --- | --- |
| Cao | [useBoardStore](../apps/web/src/features/boards/stores/useBoardStore.ts) có hơn 1.000 dòng, chứa HTTP, cập nhật lạc quan, giả lập, lưu cache và xử lý sự kiện. | Tách từng nhóm thao tác khi có ca hồi quy tương ứng. Viết rõ quy tắc bỏ phản hồi cũ giữa đổi phiên, chuyển bảng và cập nhật realtime. |
| Cao | [Kênh PostgreSQL](../apps/api/src/realtime/postgres-realtime.ts) chuyển sự kiện sau khi lưu, giữ thứ tự phát trong một tiến trình và tải lại trạng thái khi khôi phục. Lỗi phát sau khi commit có thể khiến một tab vẫn mở bỏ lỡ thay đổi. | Tách yêu cầu độ tin cậy khỏi thay đổi UI. Thêm ca thử lỗi ở lệnh phát và kiểm tra khả năng hội tụ trước khi đổi cơ chế truyền. |
| Trung bình | [mockApi](../apps/web/src/mock/mockApi.ts) xử lý nhiều route và truy cập store giao diện. Một số bộ kiểm thử thay phiên giả lập bằng HTTP mô phỏng. | Chia mock theo nhóm tính năng và dùng chung kiểm tra hình dạng dữ liệu ở các biên. |
| Trung bình | [ProfilePage](../apps/web/src/features/profile/pages/ProfilePage.tsx), [WorkspacePage](../apps/web/src/features/workspaces/pages/WorkspacePage.tsx) và [TableFilters](../apps/web/src/features/boards/table/TableFilters.tsx) trộn trạng thái giao diện với tải dữ liệu. Lint báo cập nhật đồng bộ trong effect. | Tách theo từng luồng form hoặc truy vấn và kiểm tra khi đổi tài khoản, quyền hoặc Workspace. |
| Trung bình | [DueDateBadge](../apps/web/src/features/boards/due-date/DueDateBadge.tsx) đọc thời gian trong lúc render. [Modal](../apps/web/src/shared/components/Modal.tsx) còn cảnh báo phụ thuộc của effect quản lý focus. | Giữ kiểm thử mốc thời gian và bàn phím khi chỉnh cách cập nhật. |
| Trung bình | [Kiểm thử backup PostgreSQL](../apps/api/tests/backup.postgres.test.ts) có cảnh báo luồng thực thi trong `finally`. | Rà soát việc giữ nguyên lỗi ban đầu nếu dọn dữ liệu cũng thất bại trong cụm thử riêng. |

Đợt dọn mã đã bỏ các màn hình thử lời mời thiếu điểm vào và trình xử lý `list:moved` không có nguồn phát trong API. Tuyến xem thử bảng, ca kiểm thử phân quyền và các công cụ tạo PostgreSQL cô lập vẫn được dùng.
