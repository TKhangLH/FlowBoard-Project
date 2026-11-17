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

### Chạy Drizzle Migration cho từng môi trường
```powershell
# Chạy từ apps/api với DATABASE_URL trỏ tới môi trường cần migrate
pnpm --filter @flowboard/api run db:migrate
```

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
