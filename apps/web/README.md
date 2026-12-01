# Giao diện FlowBoard

Ứng dụng web dùng React, TypeScript, Vite và Zustand. Màn hình bảng hiển thị Kanban, Bảng dữ liệu, Danh sách hoặc Lịch. Các chế độ dùng chung dữ liệu thẻ và hộp thoại chi tiết.

- Chạy toàn ứng dụng từ thư mục gốc bằng `pnpm dev`. Vite chuyển tiếp HTTP `/api` và WebSocket `/ws` đến API cổng 3001.
- Chạy riêng web bằng `pnpm --filter web dev` và mở [chế độ dữ liệu mẫu](http://localhost:5173/?data=mock).
- `src/api.ts` xử lý yêu cầu HTTP và phiên đăng nhập. `src/shared/services/websocket.ts` quản lý kết nối, đăng ký phòng bảng và kết nối lại.
- Chạy kiểm tra bằng `pnpm --filter web lint`, `pnpm --filter web typecheck`, `pnpm --filter web test` và `pnpm --filter web build`.

Xem [README dự án](../../README.md) để cấu hình API, và [hướng dẫn kiểm thử](../../docs/testing.md) để chọn bộ kiểm tra.
