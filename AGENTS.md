# FlowBoard - Quy ước cho AI
- Mục tiêu: Bảng Kanban + 3 view Table/List/Calendar dùng chung dữ liệu Card.
- Stack: React + TS + Vite, Fastify + TS, PostgreSQL, Drizzle ORM, Zod, Vitest.
- Lệnh chạy: pnpm dev | pnpm test | pnpm lint | pnpm typecheck
- Luôn đưa kế hoạch (Implementation Plan) trước khi sửa file; không sửa ngoài phạm vi kế hoạch.
- KHÔNG bao giờ đọc, in hoặc yêu cầu nội dung file .env, khóa API, mật khẩu hay dữ liệu thật.
- KHÔNG sửa test để cho pass "xanh giả"; nếu test sai, giải thích lý do và chờ người duyệt.
- KHÔNG tự ý sửa file trên nhánh main gây xung đột code; luôn làm việc trên nhánh tính năng riêng và đối chiếu cẩn thận trước khi tạo PR.
- Chuẩn commit: feat: / fix: / test: / docs:. Mỗi việc một nhánh ngắn, PR nhỏ.
