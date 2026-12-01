# Kiểm thử FlowBoard

| Mục tiêu | Nguồn kiểm thử |
| --- | --- |
| Hành vi giao diện, xử lý lỗi và phiên đăng nhập | `apps/web/src/**/*.test.*` |
| API, phân quyền, xác thực và WebSocket | `apps/api/tests` |
| Chạy trực tiếp kịch bản phân quyền | `pnpm --filter @flowboard/api test:gherkin` |
| Giao diện trong trình duyệt | `pnpm --filter web test:browser`, xem cấu hình Playwright trước khi chọn suite |
| PostgreSQL cô lập | Các lệnh `test:pbi*:local` trong `apps/api/package.json`; chạy theo tài liệu từng suite |

[Thư mục kịch bản](features/) chứa các bước nghiệm thu để kiểm tra thủ công hoặc đối chiếu với kiểm thử tự động. Bộ kiểm thử mặc định xác minh cú pháp của tất cả tệp Gherkin. Bộ chạy hành vi hiện thực thi trực tiếp [phan_quyen.feature](features/phan_quyen.feature). Các tệp có nhãn `@planned` là đề xuất chưa đưa vào nghiệm thu bản hiện hành.

## Nghiệm thu realtime bằng hai trình duyệt

Dùng bảng và tài khoản thử nghiệm với thẻ, danh sách và ảnh mẫu. Mở cùng bảng trên hai phiên trình duyệt. Để kiểm tra triển khai nhiều tiến trình, xác định hai kết nối WebSocket đi vào hai tiến trình API khác nhau.

1. Tạo thẻ có hạn chót từ Lịch ở A. Xác nhận thẻ xuất hiện một lần trong Kanban của B, đúng danh sách và hạn chót. Chuyển B sang Lịch và đối chiếu vị trí ngày.
2. Đổi tên rồi kéo thẻ vào giữa hai thẻ khác ở A. B phải hiện đúng tên và thứ tự. Lưu trữ rồi khôi phục thẻ từ A và kiểm tra danh sách đang hoạt động cùng kho lưu trữ của B.
3. Cho hai trình duyệt mở cùng chi tiết thẻ, sau đó thêm, sửa và xóa bình luận từ A. Kiểm tra nội dung của B sau từng thao tác.
4. Gán A làm người phụ trách, rồi cho A đổi và gỡ ảnh đại diện. Kiểm tra ảnh mới và ảnh thay thế trên thẻ ở B.
5. Dùng cùng tài khoản trên hai phiên để kiểm tra cột ẩn và bộ lọc của Bảng dữ liệu. Dùng tài khoản khác để kiểm tra cấu hình được cách ly.
6. Ngắt WebSocket ở B, thay đổi bảng ở A rồi kết nối lại B. So sánh trạng thái B với dữ liệu đọc lại từ API.

Các bước này là kịch bản nghiệm thu. Kết quả Vitest và kiểm thử WebSocket cục bộ xác nhận các phần sau đây độc lập với staging.

- `apps/api/tests/realtime.websocket.test.ts` kiểm tra API phát sự kiện, phân tách phòng và loại tab gửi.
- `apps/api/tests/postgres-realtime.test.ts` kiểm tra chuyển tiếp giữa hai hub. Ca dùng PostgreSQL thật chạy trong cụm cô lập.
- `apps/web/src/shared/services/websocket.test.ts` kiểm tra cập nhật phía nhận và thứ tự thẻ.
