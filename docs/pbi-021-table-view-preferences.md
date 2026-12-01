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

Cấu hình cột hiện nằm trong `user_board_view_configs.settings.hiddenColumns`. Migration [0016](../apps/api/drizzle/0016_view_types_and_user_board_view_configs.sql) tạo bảng cấu hình. Migration [0017](../apps/api/drizzle/0017_drop_table_view_preferences.sql) chuyển dữ liệu cột cũ theo thứ tự di trú hiện có. Đối chiếu schema nền theo [hướng dẫn reconciliation](migration-reconciliation.md) trước khi chuẩn bị cơ sở dữ liệu thử nghiệm.

Kiểm tra tích hợp bằng cách ẩn **Người được gán**, nhấn **Áp dụng**, tải lại trang và kiểm tra cột vẫn ẩn. Bật lại cột và lặp lại thao tác. Đổi sang board khác để kiểm tra hai cấu hình độc lập.
