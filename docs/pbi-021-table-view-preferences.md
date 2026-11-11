# PBI-021 — API cấu hình cột Table View

Cấu hình lưu theo từng tài khoản trên từng board. Tên thẻ luôn hiển thị. Khi chưa có cấu hình, Table View hiện tất cả cột.

## Contract cho frontend

| Method | URL | Khi gọi |
| --- | --- | --- |
| GET | `/api/boards/:boardId/table-view/preferences` | Khi mở Table View, đổi board hoặc tải lại trang |
| PUT | `/api/boards/:boardId/table-view/preferences` | Khi người dùng nhấn **Áp dụng** |

Cả hai yêu cầu phiên đăng nhập qua header `Authorization: Bearer <accessToken>` và quyền đọc board. Backend dùng tài khoản trong phiên đăng nhập.

Body JSON của PUT:

```json
{ "hiddenColumns": ["assignees", "dueDate"] }
```

Cả hai trả `200 OK` với cùng cấu trúc:

```json
{ "data": { "hiddenColumns": ["assignees", "dueDate"] } }
```

| Mã cột có thể ẩn | Cột |
| --- | --- |
| `assignees` | Người được gán |
| `description` | Mô tả |
| `dueDate` | Hạn chót |

PUT thay toàn bộ danh sách. Gửi `{"hiddenColumns":[]}` để hiện tất cả. GET lần đầu cũng trả danh sách rỗng. Backend trả `400` nếu body thiếu trường, chứa mã lạ, mã cột Tên thẻ hoặc mã trùng. Các lỗi truy cập là `401`, `403` hoặc `404`. Lỗi lưu từ dịch vụ trả `503`. FE chỉ áp dụng cấu hình sau khi PUT thành công và giữ cấu hình cũ khi lưu lỗi.

## Migration và tích hợp

Trên DB thử nghiệm mới, hoàn thành bước chuẩn bị schema nền theo [hướng dẫn reconciliation](migration-reconciliation.md) trước. Sau khi có bảng `users` và `boards`, áp dụng [SQL bổ sung](../apps/api/db/migrations/002_create_table_view_preferences.sql) một lần trước khi gọi API. Runner `db:migrate` không áp dụng file này và kiểm tra catalog theo schema nền. Việc triển khai trên DB dùng chung cần đi theo quy trình duyệt migration của team.

Kiểm tra tích hợp bằng cách ẩn **Người được gán**, nhấn **Áp dụng**, tải lại trang và kiểm tra cột vẫn ẩn. Bật lại cột và lặp lại thao tác. Đổi sang board khác để kiểm tra hai cấu hình độc lập.
