# FlowBoard

FlowBoard là ứng dụng quản lý công việc theo Workspace và bảng. Bốn chế độ **Bảng Kanban**, **Bảng dữ liệu**, **Danh sách** và **Lịch** dùng chung dữ liệu thẻ. Người có quyền có thể tạo và sửa thẻ ở cả bốn chế độ. Thẻ được lưu trữ trước khi người có quyền xóa vĩnh viễn.

## Tính năng

- Kéo thả và sắp thứ tự thẻ, sao chép thẻ, đặt hạn chót, gắn nhãn, phân công, checklist, bình luận, đính kèm và bìa thẻ.
- Workspace, vai trò theo bảng, lời mời qua email hoặc liên kết, đăng nhập bằng email và tùy chọn Google.
- Tìm bảng và thẻ trong PostgreSQL, hỗ trợ chuỗi con tiếng Việt có dấu hoặc không dấu trong phạm vi quyền truy cập.
- WebSocket đồng bộ thay đổi trên bảng và thông báo. PostgreSQL `LISTEN/NOTIFY` chuyển sự kiện giữa các tiến trình API. Firebase Cloud Messaging gửi thông báo đẩy khi được cấu hình.

## Chạy trên máy

Dùng **Node.js 22** và **pnpm 9**, cùng phiên bản chính với CI.

```sh
pnpm install --frozen-lockfile
```

**Xem giao diện với dữ liệu mẫu.** Chạy `pnpm --filter web dev` và mở [chế độ dữ liệu mẫu](http://localhost:5173/?data=mock).

**Chạy với API.** Chuẩn bị PostgreSQL cục bộ và khởi tạo schema theo [hướng dẫn phát triển API](docs/auth-development.md). Sau đó chạy `pnpm dev` từ thư mục gốc và mở [FlowBoard cục bộ](http://localhost:5173/). Vite chuyển tiếp `/api` và `/ws` tới API cổng 3001. Có thể kiểm tra API qua [endpoint health cục bộ](http://localhost:3001/health).

## Kiểm tra

| Lệnh | Mục đích |
| --- | --- |
| `pnpm lint` | Kiểm tra quy tắc mã nguồn của các ứng dụng |
| `pnpm typecheck` | Kiểm tra TypeScript |
| `pnpm test` | Chạy bộ Vitest mặc định |
| `pnpm build` | Biên dịch API và đóng gói web |
| `pnpm --filter @flowboard/api test:gherkin` | Chạy kịch bản phân quyền được nối với Vitest |

Xem [hướng dẫn kiểm thử](docs/testing.md) để biết phạm vi của từng bộ và cách kiểm tra realtime bằng hai trình duyệt.

## Cấu trúc dự án

| Đường dẫn | Nội dung |
| --- | --- |
| [apps/web](apps/web/) | React, TypeScript, Vite, Zustand và các chế độ xem bảng |
| [apps/api](apps/api/) | Fastify, Zod, PostgreSQL, Drizzle và WebSocket Gateway |
| [apps/api/drizzle](apps/api/drizzle/) | Migration PostgreSQL |
| [docs/features](docs/features/) | Kịch bản nghiệm thu và đặc tả theo tính năng |

Tài liệu tham chiếu gồm [API](docs/api-contract.md), [WebSocket](docs/pbi-031-websocket-fe-handoff.md), [cấu hình môi trường](docs/environments.md), [CI/CD](docs/ci-cd.md), [rà soát mã nguồn](docs/code-review.md) và [đăng nhập Google](docs/google-sign-in.md).
