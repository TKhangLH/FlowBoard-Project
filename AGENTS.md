# FlowBoard - Quy ước cho AI

## 1. Mục tiêu dự án
- Bảng Kanban kèm 3 chế độ xem: Table, List, Calendar dùng chung dữ liệu Card.

## 2. Tech Stack
- Frontend: React + TypeScript + Vite, Tailwind CSS + shadcn/ui, @dnd-kit, TanStack Table, FullCalendar (MIT).
- State/Data: TanStack Query + Zustand.
- Backend: Node.js + Fastify (TypeScript), Zod, Drizzle ORM, pino.
- Database: PostgreSQL (Docker).
- Testing: Vitest (unit), Playwright (E2E), k6 (load test).
- Quản lý gói: pnpm (Monorepo: apps/web, apps/api, packages/shared).

## 3. Lệnh vận hành
- Chạy môi trường dev: `pnpm dev`
- Chạy kiểm thử: `pnpm test`
- Kiểm tra kiểu dữ liệu: `pnpm typecheck`
- Soát lỗi code: `pnpm lint`

## 4. Nguyên tắc làm việc & Sửa mã nguồn
- Luôn đưa ra Implementation Plan (kế hoạch thực hiện) chi tiết trước khi sửa file.
- Tuyệt đối không chỉnh sửa bất kỳ file nào nằm ngoài phạm vi đã được con người duyệt (Approve).
- Mỗi tính năng làm trên một nhánh riêng (`feature/<mã-việc>-<mô-tả>`), mở PR nhỏ.
- Định dạng commit chuẩn: `feat:`, `fix:`, `test:`, `docs:`.

## 5. Quy định kiểm thử (Testing)
- Không bao giờ sửa test chỉ để cho test "xanh" (pass).
- Nếu test fail: Kiểm tra và sửa lại code logic. Nếu nghi ngờ kịch bản test sai, phải giải thích rõ lý do và chờ con người xác nhận.
- Đảm bảo các scenario trong file `.feature` tương ứng đều có test bao phủ.

## 6. Bảo mật & Dữ liệu
- Tuyệt đối không đọc, ghi, in ra màn hình hoặc gửi nội dung từ file `.env`, API key, token, mật khẩu hoặc dữ liệu thật.
- Chỉ sử dụng dữ liệu giả lập (mock data / seed data) khi thực hiện kiểm thử.