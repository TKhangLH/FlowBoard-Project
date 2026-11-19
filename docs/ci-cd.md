# Hướng dẫn cấu hình CI/CD (PBI-003)

Workflow `.github/workflows/ci-cd-staging.yml` tự động chạy kiểm tra chất lượng và deploy lên **Staging** qua **GitHub Actions**.

## 1. Luồng hoạt động
- **Khi tạo/cập nhật Pull Request vào `main`:**
  - `backend-ci`: chạy `lint`, `typecheck`, `test`, `build` cho `@flowboard/api`.
  - `frontend-ci`: chạy `lint`, `typecheck`, `test`, `build` cho `web`.
- **Khi push/merge vào `main` (sau khi cả 2 job CI đều pass):**
  - `deploy-staging`:
    1. Gọi Render Deploy Hook để rebuild & deploy Backend Staging (`flowboard-api-staging`).
    2. Chạy Vercel CLI deploy Frontend Staging (`flowboard-staging`) với `VITE_API_URL`.

## 2. Cấu hình GitHub Secrets & Variables
Vào **Repository → Settings → Secrets and variables → Actions** và thêm:

### Secrets (`Repository secrets`)
| Tên Secret | Cách lấy |
| --- | --- |
| `RENDER_STAGING_DEPLOY_HOOK_URL` | Render Dashboard → `flowboard-api-staging` → **Settings** → **Deploy Hook** |
| `VERCEL_TOKEN` | Vercel Account Settings → **Tokens** → **Create** |
| `VERCEL_ORG_ID` | Giá trị `orgId` trong file `apps/web/.vercel/project.json` (hoặc Vercel Team Settings) |
| `VERCEL_PROJECT_ID` | Giá trị `projectId` trong file `apps/web/.vercel/project.json` (hoặc Project Settings) |

### Variables (`Repository variables`, tùy chọn)
| Tên Variable | Giá trị mặc định nếu không đặt |
| --- | --- |
| `VITE_API_URL` | `https://flowboard-api-staging.onrender.com` |
