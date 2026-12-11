# Môi trường vận hành FlowBoard (Staging & Production)

Tài liệu này hướng dẫn thiết lập 2 môi trường độc lập **Staging** và **Production** trên **Vercel (Frontend)**, **Render (Backend)** và **Supabase (PostgreSQL)**.

> **Lưu ý bảo mật:** Không bao giờ lưu mật khẩu DB, `JWT_SECRET`, `EMAIL_PAYLOAD_KEY` hoặc file `.env` thật lên Git.

---

## 1. Tổng quan URL các môi trường

| Môi trường | Frontend (Vercel) | Backend (Render - Docker) | Database (Supabase) |
| --- | --- | --- | --- |
| **Staging** | `https://flowboard-staging.vercel.app` *(cập nhật URL thật sau khi deploy)* | `https://flowboard-api-staging.onrender.com` *(cập nhật URL thật sau khi deploy)* | Project `FlowBoard-Staging` |
| **Production** | `https://flowboard.vercel.app` *(cập nhật URL thật sau khi deploy)* | `https://flowboard-api-prod.onrender.com` *(cập nhật URL thật sau khi deploy)* | Project `FlowBoard` |

---

## 2. Cấu hình Backend trên Render (`apps/api`)

Tạo 2 Web Services miễn phí trên Render:
- **`flowboard-api-staging`**: theo dõi nhánh `staging` (hoặc `develop` / `main` khi chưa tách nhánh).
- **`flowboard-api-prod`**: theo dõi nhánh `main`.

### Thông số build & chạy
- **Language / Runtime:** `Docker`
- **Root Directory:** *(để trống — dùng root monorepo để có `pnpm-workspace.yaml` và `pnpm-lock.yaml`)*
- **Dockerfile Path:** `apps/api/Dockerfile`
- **Health Check Path:** `/health`

### Biến môi trường bắt buộc trên Render
- `NODE_ENV=production`
- `PORT=3001`
- `DATABASE_URL` = chuỗi kết nối Supabase tương ứng (`FlowBoard-Staging` cho Staging, `FlowBoard` cho Production)
- `JWT_SECRET` = chuỗi ngẫu nhiên >= 32 ký tự (khác nhau giữa Staging và Production)
- `JWT_ISSUER=flowboard-api`
- `JWT_AUDIENCE=flowboard-web`
- `AUTH_ALLOWED_ORIGINS` = URL HTTPS của Frontend Vercel tương ứng (không có dấu `/` ở cuối)
- `AUTH_COOKIE_SECURE=true`
- `AUTH_COOKIE_SAME_SITE=none` *(bắt buộc khi Frontend trên `*.vercel.app` gọi sang Backend trên `*.onrender.com`)*
- Nhóm biến Email (`EMAIL_ENV`, `EMAIL_APP_URL`, `EMAIL_PAYLOAD_KEY`, `MAIL_FROM`, `SMTP_*`, `MAIL_QUEUE_*`) theo `.env.example`

### Migration tìm kiếm trước khi phát hành

- **Staging** áp dụng [0015_global_search.sql](../apps/api/drizzle/0015_global_search.sql) qua [quy trình CI/CD](ci-cd.md) trước khi gửi yêu cầu deploy.
- **Production** áp dụng cùng file SQL qua quy trình migration được duyệt của môi trường sau khi có schema Board/List/Card và membership, trước khi deploy BE và FE.
- **Local** áp dụng cùng file SQL lên PostgreSQL dev đã có schema Board/List/Card và membership trước khi khởi động BE.

Khi BE khởi động, nó kiểm tra hàm chuẩn hóa bằng chính kết nối runtime. Role runtime cần `USAGE` trên `public` và schema cài `unaccent`, cùng `EXECUTE` trên hàm chuẩn hóa và `unaccent(regdictionary, text)`. Lệnh `db:migrate` chỉ đối chiếu schema nền local/test và bỏ qua file bổ sung này.

### Tác vụ nền

Email dùng lease. Các lượt dọn login attempts, password reset, avatar và tệp đính kèm dùng khóa theo dòng. Từng tiến trình API quét thẻ sắp đến hạn theo lịch riêng. Khóa chống trùng thông báo và email bảo vệ kết quả, còn chi phí quét có thể tăng theo số tiến trình.

### Migration màu bìa trước khi phát hành

- **Staging** áp dụng [0025_card_cover_color.sql](../apps/api/drizzle/0025_card_cover_color.sql) qua [CI/CD](ci-cd.md) trước khi deploy.
- **Local và Production** áp dụng cùng file SQL qua quy trình cập nhật cơ sở dữ liệu của môi trường. Cơ sở dữ liệu cần có cột `cards.cover_attachment_id` từ [0014_card_attachments.sql](../apps/api/drizzle/0014_card_attachments.sql).

---

## 3. Cấu hình Frontend trên Vercel (`apps/web`)

1. Import repository `FlowBoard-Project` trên Vercel.
2. **Root Directory:** `apps/web`
3. **Framework Preset:** `Vite`
4. **Build Command:** `pnpm build` (hoặc `pnpm --filter web build` nếu build từ root)
5. **Output Directory:** `dist`
6. **Environment Variables:**
   - **Preview / Staging:** `VITE_API_URL` = URL HTTPS của `flowboard-api-staging` trên Render
   - **Production:** `VITE_API_URL` = URL HTTPS của `flowboard-api-prod` trên Render
7. File `apps/web/vercel.json` đã cấu hình sẵn rewrite `/(.*) -> /index.html` cho React SPA.

### Realtime giữa nhiều tiến trình API

Web dùng `/ws` để đồng bộ bảng và thông báo. Endpoint SSE `/api/boards/:boardId/events` cung cấp sự kiện hạn chót từ bộ nhớ của từng tiến trình API.

Mỗi tiến trình mở một kết nối PostgreSQL dài hạn để lắng nghe kênh realtime. Mặc định, kết nối này dùng cùng cấu hình cơ sở dữ liệu với API. Nếu kết nối API đi qua bộ gom kết nối theo giao dịch (transaction pooling), hãy cấu hình `REALTIME_DATABASE_URL` trên máy chủ để trỏ đến kết nối trực tiếp hoặc bộ gom theo phiên (session pooling) của cùng cơ sở dữ liệu. Kết nối này cần thêm một chỗ trong giới hạn kết nối cho mỗi tiến trình API.

PostgreSQL chuyển tiếp sự kiện đến các tiến trình đang lắng nghe. Khi kết nối lắng nghe được khôi phục, API yêu cầu trình duyệt kết nối lại để tải dữ liệu mới. Cơ chế này cập nhật trạng thái sau khi kết nối lại và không lưu lịch sử sự kiện để phát lại.

Khi nội dung gửi qua `NOTIFY` đạt 8.000 byte, tiến trình phát gửi tín hiệu đồng bộ lại để các tiến trình nhận yêu cầu WebSocket kết nối lại. Khi tăng số tiến trình hoặc lượng sự kiện, theo dõi cảnh báo `Realtime PostgreSQL transport unavailable`, số lần WebSocket kết nối lại và số kết nối PostgreSQL đang dùng.
