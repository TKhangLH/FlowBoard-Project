# Hướng dẫn cấu hình CI/CD (PBI-003)

Workflow `.github/workflows/ci-cd-staging.yml` tự động chạy kiểm tra chất lượng và deploy lên **Staging** qua **GitHub Actions**.

## 1. Luồng hoạt động
- **Khi tạo/cập nhật Pull Request vào `main`:**
  - `backend-ci` chạy `lint`, `typecheck`, `test`, `test:pbi047:local` và `build` cho `@flowboard/api`. Test PBI-047 tạo và dọn PostgreSQL cô lập trên runner.
  - `frontend-ci`: chạy `lint`, `typecheck`, `test`, `build` cho `web`.
- **Khi push/merge vào `main` (sau khi cả 2 job CI đều pass):**
  - `deploy-staging`:
    1. Áp dụng `0015_global_search.sql` và `0025_card_cover_color.sql` lên Supabase Staging. Thiếu cấu hình hoặc lỗi SQL sẽ dừng job trước khi gửi yêu cầu deploy.
    2. Gọi Render Deploy Hook để rebuild và deploy Backend Staging (`flowboard-api-staging`).
    3. Chạy Vercel CLI deploy Frontend Staging (`flowboard-staging`) với `VITE_API_URL`.

Để giữ thứ tự trên, cấu hình Render và Vercel Staging deploy qua workflow này. Nếu các dịch vụ tự deploy từ Git, tắt luồng tự deploy để tránh bỏ qua bước migration.

### Phạm vi migration

- Staging dựa trên schema nền đã được thiết lập. Danh sách SQL chạy khi deploy nằm trong workflow và hiện gồm đúng hai tệp ở trên. Khi thêm migration, hãy xác định schema đầu vào, thứ tự phụ thuộc và kiểm tra chạy lại trên PostgreSQL cô lập trước khi đưa tệp vào quy trình deploy.
- Nhận diện tệp lịch sử bằng đường dẫn và tên đầy đủ vì một số tiền tố số xuất hiện nhiều lần. Giữ nguyên các tệp lịch sử. Quy trình `db:migrate` dành cho đối chiếu schema nền local/test và danh sách staging có phạm vi riêng. Xem [quy trình đối chiếu](migration-reconciliation.md) trước khi dùng SQL lịch sử, đặc biệt là `0000_initial.sql`, có lệnh xóa bảng.

### Kiểm tra theo package

CI chạy lệnh trong từng package để dùng phiên bản TypeScript, Vitest và kiểu Node được khai báo ở package đó. Dùng `pnpm --filter @flowboard/api <lệnh>` cho API và `pnpm --filter web <lệnh>` cho web để tái hiện các bước CI. Khi nâng phiên bản công cụ, kiểm tra cả hai package với lockfile cố định.

## 2. Cấu hình GitHub Secrets & Variables
Vào **Repository → Settings → Secrets and variables → Actions** và thêm:

### Secrets (`Repository secrets`)
| Tên Secret | Cách lấy |
| --- | --- |
| `STAGING_MIGRATION_DATABASE_URL` | Kết nối PostgreSQL của riêng dự án Supabase Staging. Role cần quyền cập nhật hàm tìm kiếm, cài `unaccent` khi cần và chạy `ALTER TABLE public.cards`. Dùng địa chỉ runner truy cập được và xác minh TLS (`sslmode=verify-full`). |
| `RENDER_STAGING_DEPLOY_HOOK_URL` | Render Dashboard → `flowboard-api-staging` → **Settings** → **Deploy Hook** |
| `VERCEL_TOKEN` | Vercel Account Settings → **Tokens** → **Create** |
| `VERCEL_ORG_ID` | Giá trị `orgId` trong file `apps/web/.vercel/project.json` (hoặc Vercel Team Settings) |
| `VERCEL_PROJECT_ID` | Giá trị `projectId` trong file `apps/web/.vercel/project.json` (hoặc Project Settings) |

### Variables (`Repository variables`, tùy chọn)
| Tên Variable | Giá trị mặc định nếu không đặt |
| --- | --- |
| `VITE_API_URL` | `https://flowboard-api-staging.onrender.com` |
