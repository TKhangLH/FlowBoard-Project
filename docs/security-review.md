# Rà soát bảo mật PBI-037 (Sprint 5)

Tài liệu ghi lại kết quả rà soát bảo mật trước khi phát hành FlowBoard lên Production.
Mỗi phần do người phụ trách tương ứng điền; các mục ghi **Chờ** là chưa có kết quả tại thời điểm lập tài liệu.

| Thông tin | Giá trị |
| --- | --- |
| Ngày rà soát | 2026-11-28 |
| Nhánh | `docs/pbi-037-fe-security-review` |
| Phạm vi | Token đặt lại mật khẩu / mời / xác minh, upload tệp, WebSocket, rate limit, phân quyền, Supabase RLS, XSS, lưu token FE, biến môi trường, phụ thuộc, CI |
| Người phụ trách | Khang (báo cáo, README), Thắng (BE), Uyên + Thuật (FE), Tâm (Supabase RLS) |
| Môi trường đối chiếu | Local, Staging (`flowboard-api-staging.onrender.com`), Production (`flowboard-api-prod.onrender.com`) |

> Tài liệu không chứa giá trị bí mật thật (mật khẩu, khoá JWT, chuỗi kết nối DB, token). Chỉ ghi tên biến và vị trí cấu hình.

---

## 1. Tổng hợp phát hiện

| ID | Khu vực | Mức | Mô tả ngắn | Trạng thái | Phụ trách |
| --- | --- | --- | --- | --- | --- |
| FE-01 | Lưu token | High | Access token JWT được persist vào `localStorage`, đọc được bằng JavaScript | Chấp nhận cho bản phát hành, có kế hoạch follow-up | Thuật |
| FE-02 | WebSocket | Medium | JWT gắn vào query string `?token=` của WebSocket, có thể lộ trong access log | Cần phối hợp BE | Thuật + Thắng |
| FE-03 | Token mời | Low | Invitation token lưu `sessionStorage` tối đa 30 phút | Chấp nhận (dùng một lần, TTL ngắn) | Thuật |
| FE-04 | Token đặt lại mật khẩu | — | Token bị xoá khỏi URL ngay, chỉ giữ trong RAM, xoá sau khi dùng | Đạt | Thuật |
| FE-05 | Xoá phiên | — | Logout/401 xoá token khỏi store và ngắt WebSocket | Đạt | Thuật |
| FE-06 | Biến môi trường | Medium | Thiếu `VITE_API_URL` thì bundle rơi về same-origin, lỗi khó chẩn đoán | Cần kiểm tra cấu hình Prod | Thuật |
| FE-07 | CI/CD | Medium | Workflow Staging deploy bằng `vercel --prod` với URL API Staging | Cần xác nhận tách project Prod/Staging | Tâm + Khang |
| DEP-01 | Phụ thuộc | Critical (dev-only) | `tinypool` và `@vitest/mocker` trong bộ test có lỗ hổng RCE/path traversal | Không ảnh hưởng runtime Prod; nâng cấp sau phát hành | Cả nhóm |
| CI-01 | CI | — | Cảnh báo Node 20 của GitHub Actions | Đã xử lý (Node 22) | — |
| CI-02 | CI | Low | `oxlint` còn 7 warning, 0 error | Không chặn phát hành | Uyên + Thuật |
| BE-xx | Backend | Chờ | Token reset/mời/xác minh, upload, WebSocket, rate limit, RBAC, log | Chờ Thắng | Thắng |
| SUP-xx | Supabase | Chờ | RLS / tắt Data API cho Staging và Prod | Chờ Tâm | Tâm |
| XSS-xx | Frontend | Chờ | Markdown, tên file, bình luận, mention, ẩn/hiện theo vai trò | Chờ Uyên | Uyên |

---

## 2. FE — Lưu token (Thuật)

### 2.1 Kiểm kê token

| Token | Nơi lưu | Thời hạn | JavaScript đọc được | Đánh giá |
| --- | --- | --- | --- | --- |
| Access token (JWT) | `localStorage`, key `flowboard-auth-storage-v2` (zustand `persist`) | Ngắn hạn (theo `JWT` của BE) | Có | Rủi ro XSS (FE-01) |
| Refresh token | Cookie `refresh_token` (`httpOnly`, `sameSite` theo cấu hình BE) | Dài hạn, có rotate/thu hồi | Không | Đạt |
| Reset token | State React của `PasswordRecoveryPage`, xoá khỏi URL khi mount | Theo token BE | Chỉ trong lúc trang mở | Đạt |
| Invitation token | `sessionStorage`, key `flowboard-pending-invitation` | 30 phút | Có (cùng tab) | Chấp nhận (FE-03) |
| Xác thực WebSocket | Query string `?token=<accessToken>` | Theo access token | Có (URL/log) | Cần xử lý (FE-02) |
| `clientId` tab | `sessionStorage`, key `flowboard.tab_client_id` | Theo tab | Có | Không nhạy cảm |

Bằng chứng:
- `apps/web/src/features/auth/stores/useAuthStore.ts:155-161` — `persist` với `createJSONStorage(() => localStorage)`, `partialize` gồm `user`, `token`, `isAuthenticated`.
- `apps/web/src/features/auth/apiSession.ts:20-35` — token hiện hành đọc từ store, cập nhật sau refresh.
- `apps/api/src/app.ts:212-218` — cookie refresh đặt `httpOnly: true`, `sameSite` theo `AUTH_COOKIE_SAME_SITE`.
- `apps/web/src/shared/utils/wsUrl.ts:28-37` — token và `clientId` đưa vào query string.
- `apps/web/src/features/invitations/invitationNavigation.ts:1-38` — token mời chỉ lưu `sessionStorage`, TTL 30 phút, xoá khỏi URL trước khi điều hướng.
- `apps/web/src/features/auth/components/PasswordRecoveryPage.tsx:18-40, 74-93` — đọc token từ query, xoá khỏi URL, xoá state sau khi đặt lại mật khẩu.
- `apps/web/index.html:5` — `meta name="referrer" content="no-referrer"`.

### 2.2 Chi tiết phát hiện

**FE-01 — Access token trong `localStorage` (High)**
- Tác động: bất kỳ lỗ hổng XSS nào cũng đọc được `flowboard-auth-storage-v2` và gửi token ra ngoài; token sống tới khi hết hạn nên không cần refresh cookie.
- Giảm thiểu hiện có: access token ngắn hạn, refresh token `httpOnly`, logout xoá store, 401 xoá phiên, `referrer: no-referrer`.
- Quyết định trong Sprint 5: **giữ nguyên** để không phá luồng hydrate/WebSocket trong Code Freeze; ghi nhận là rủi ro tồn tại và làm follow-up.
- Follow-up đề xuất (PBI riêng):
  1. Bỏ `token` khỏi `partialize`, chỉ giữ `user`/`isAuthenticated` (hoặc bỏ cả persist).
  2. Khi app khởi động, gọi `/api/auth/refresh` (cookie) để lấy access token mới trước khi mở WebSocket.
  3. Cập nhật test `useAuthStore`, `api.test`, `websocket.test` và kiểm tra lại luồng 2 tab.

**FE-02 — JWT trong query string WebSocket (Medium)**
- Tác động: URL WebSocket (kèm JWT) có thể xuất hiện trong access log của Render, proxy, công cụ APM hoặc lịch sử mạng.
- Đề xuất: dùng `Sec-WebSocket-Protocol` hoặc ticket ngắn hạn dùng một lần do BE cấp; nếu giữ query thì phải tắt log query string tại hạ tầng.
- Cần Thắng xác nhận phương án trước khi đổi FE (`wsUrl.ts`, `websocket.ts`).

**FE-03 — Invitation token trong `sessionStorage` (Low)**
- Chỉ tồn tại trong tab hiện tại, tối đa 30 phút, bị xoá sau khi chấp nhận hoặc hết hạn.
- Cần BE đảm bảo token mời dùng một lần và có hạn (thuộc phần BE-xx).

**FE-04 — Reset token (Đạt)**
- Token bị xoá khỏi URL ngay sau khi đọc, không ghi vào storage, xoá khỏi state khi thành công hoặc khi token không hợp lệ.
- Trang đặt lại mật khẩu xoá phiên local sau khi đổi mật khẩu (`PasswordRecoveryPage.tsx:79-80`).

**FE-05 — Xoá phiên (Đạt)**
- `logout` ngắt WebSocket, gọi `/api/auth/logout`, xoá `user`/`token`/`isAuthenticated` (`useAuthStore.ts:125-144`).
- 401 sau khi refresh thất bại xoá phiên (`useAuthStore.ts:168-174`).
- `localStorage` vẫn còn object auth với `token: null` — chấp nhận được, không chứa bí mật.

**FE-06 — Thiếu `VITE_API_URL` (Medium)**
- `apps/web/src/api.ts:6-14`: nếu biến rỗng, `resolveApiUrl` trả về đường dẫn tương đối; trên Vercel request rơi vào rewrite SPA và trả HTML thay vì JSON.
- Build local không có biến cho ra bundle không chứa URL API (đã kiểm chứng ở mục 3.3).
- Đề xuất: thêm bước CI kiểm tra bundle sau build (grep URL API) và smoke test `/health` sau deploy.

**FE-07 — Staging deploy bằng `vercel --prod` (Medium)**
- `.github/workflows/ci-cd-staging.yml:154-166` deploy bằng `npx vercel --prod` với `VITE_API_URL` mặc định là API Staging.
- Nếu Prod và Staging dùng chung Vercel project, một lần merge `main` có thể promote bản Staging lên domain Prod.
- Cần xác nhận `VERCEL_PROJECT_ID` của Staging khác Prod, hoặc tách workflow Prod có người duyệt.

### 2.3 Kiểm tra không lộ bí mật trong log

- `apps/web/src/shared/services/websocket.ts:103-127` chỉ log thông điệp lỗi parse, mã đóng kết nối; không log URL/token.
- Không có `console.log` token trong `apps/web/src` (rà bằng `grep -n "token" apps/web/src` và `grep -n "console\." apps/web/src`).
- Lưu ý: không log kết quả `resolveWsUrl()` vì URL chứa token.

---

## 3. FE — Biến môi trường và `VITE_API_URL` (Thuật)

### 3.1 Kiểm kê biến

| Biến | Nơi dùng | Có trong bundle? | Ghi chú |
| --- | --- | --- | --- |
| `VITE_API_URL` | `apps/web/src/api.ts:6-10`, `apps/web/src/shared/utils/wsUrl.ts:9-11` | Có (công khai theo thiết kế) | Base URL của REST và WebSocket |
| `import.meta.env.DEV` / `MODE` | `dataMode.ts`, `App.tsx` | Do Vite thay thế lúc build | Không phải bí mật |
| Biến BE (`JWT_SECRET`, `DATABASE_URL`, `EMAIL_PAYLOAD_KEY`, `SMTP_*`, …) | Chỉ `apps/api` | Không | Không có tiền tố `VITE_`, không bị nhúng vào FE |

Kết luận: không có bí mật nào mang tiền tố `VITE_`; FE chỉ phụ thuộc một biến công khai.

### 3.2 Cơ chế nạp biến

- `apps/web/vite.config.ts:7` đặt `envDir: false`: **không đọc file `.env` local** khi build.
- Biến vẫn được nhận từ `process.env` do Vercel/CI inject (Vite hợp nhất biến môi trường tiến trình có tiền tố `VITE_`).
- Local dev dùng proxy Vite cho `/api` và `/ws` (`vite.config.ts:9-19`), nên không cần `VITE_API_URL`.
- CI Staging truyền biến khi build (`.github/workflows/ci-cd-staging.yml:76-79`) và khi deploy (dòng 160-166).
- `.env.example:32-33` và `docs/environments.md:52-62` mô tả biến cho Staging/Prod.

### 3.3 Kiểm chứng build (đã chạy)

```powershell
# 1) Build với URL Prod giả lập
$env:VITE_API_URL='https://flowboard-api-prod.onrender.com'
pnpm --filter web build

# 2) URL Prod phải xuất hiện trong bundle
Get-ChildItem apps/web/dist/assets/*.js |
  ForEach-Object { $c = Get-Content $_.FullName -Raw; if ($c -match 'flowboard-api-prod') { $_.Name } }

# 3) Không được có bí mật trong bundle
Select-String -Path apps/web/dist/assets/*.js -Pattern 'JWT_SECRET|EMAIL_PAYLOAD_KEY|SMTP_PASSWORD|DATABASE_URL|service_role'
```

Kết quả:
- Build thành công (`tsc -b && vite build`).
- `useAuthStore-*.js` chứa `https://flowboard-api-prod.onrender.com` → biến được nhúng đúng.
- Không tìm thấy `JWT_SECRET`, `EMAIL_PAYLOAD_KEY`, `SMTP_PASSWORD`, `DATABASE_URL`, `service_role` trong bundle.
- Bản build **không** đặt biến cho ra bundle không chứa URL API → xác nhận rủi ro FE-06.

### 3.4 Checklist xác minh `VITE_API_URL` trên Prod

Chưa tick vì cần quyền Vercel và URL Prod thật (tài liệu đang dùng placeholder).

- [ ] Vercel → Project Prod → Settings → Environment Variables: `VITE_API_URL=https://flowboard-api-prod.onrender.com` cho **Production**.
- [ ] Preview/Staging dùng `https://flowboard-api-staging.onrender.com`; không đặt giá trị Staging ở phạm vi "All Environments".
- [ ] Deploy lại Prod sau khi đổi biến (biến được nhúng lúc build, không đổi runtime).
- [ ] DevTools → Network khi đăng nhập: request đi tới `flowboard-api-prod.onrender.com`, không phải `*.vercel.app`.
- [ ] WebSocket mở `wss://flowboard-api-prod.onrender.com/ws` và kết nối thành công.
- [ ] Kiểm tra bundle đang chạy: tìm `flowboard-api-prod` trong file JS, không có `flowboard-api-staging`, `localhost`.
- [ ] Cookie `refresh_token` có `HttpOnly`, `Secure`, `SameSite=None` khi cross-site Vercel ↔ Render.
- [ ] Smoke test: đăng nhập → F5 (refresh token) → mở Board → realtime 2 tab → upload tệp → thông báo.
- [ ] Ghi lại URL Prod thật vào `docs/environments.md` và README.
- [ ] Phương án rollback: Vercel → Deployments → chọn bản trước → Promote; Render → Rollback deploy gần nhất.

---

## 4. Frontend — XSS và phân quyền giao diện (chờ Uyên)

Nội dung cần điền:
- Markdown: `react-markdown` + `rehype-sanitize` có bật cho mô tả thẻ/bình luận không; thử payload `<img onerror>`, `<script>`, link `javascript:`.
- Tên file đính kèm và URL có chữ ký: escape khi render, không dựng HTML từ tên file.
- Bình luận và mention: render dạng text, không `dangerouslySetInnerHTML`.
- Ẩn/hiện chức năng theo vai trò Admin/Member/Observer; kiểm tra cả khi gọi API trực tiếp (FE chỉ là lớp UX, BE phải chặn).
- Token/bí mật không xuất hiện trong thông báo lỗi hiển thị cho người dùng.

---

## 5. Backend — Token, upload, WebSocket, rate limit, RBAC (chờ Thắng)

Nội dung cần điền:
- Token đặt lại mật khẩu / mời / xác minh email: băm trong DB, có hạn, dùng một lần, thu hồi phiên liên quan.
- Upload: giới hạn 10MB, kiểm tra MIME thực, bucket riêng tư, URL có chữ ký ngắn hạn, quyền xoá/tải theo vai trò.
- WebSocket: xác thực token khi handshake, kiểm tra `Origin` theo `AUTH_ALLOWED_ORIGINS`, room theo Board và membership.
- Rate limit: đăng nhập, quên mật khẩu, đặt lại mật khẩu, upload.
- RBAC: Admin/Member/Observer cho từng endpoint; trả 403 thống nhất.
- Log: không ghi token, cookie, mật khẩu, chuỗi kết nối DB.

---

## 6. Supabase — RLS / Data API (chờ Tâm)

Nội dung cần điền:
- Bật RLS hoặc tắt Data API cho **Staging** và **Production**; liệt kê bảng đang ở trạng thái `UNRESTRICTED`.
- Xác nhận backend kết nối bằng role riêng vẫn hoạt động sau khi bật RLS (đăng nhập, CRUD Board/Card, upload, tìm kiếm).
- Kiểm tra không còn endpoint Supabase public trả dữ liệu khi gọi bằng anon key.
- Ghi lại câu lệnh/kiểm tra đã dùng và thời điểm áp dụng.

---

## 7. Phụ thuộc và CI

### 7.1 Kết quả `pnpm audit`

Chạy ngày 2026-11-28: **6 lỗ hổng (2 critical, 4 moderate)**, tất cả nằm trong chuỗi công cụ test/dev, không có trong bundle Production.

| Gói | Mức | Lỗ hổng | Phiên bản vá | Đường dẫn |
| --- | --- | --- | --- | --- |
| `tinypool` | Critical | Prototype pollution → RCE trong worker options / `run()` | `>=2.1.1`, `>=2.1.2` | `vitest > tinypool` (api, web) |
| `@vitest/mocker` | Moderate | Path traversal / arbitrary file read; code injection qua mock | `>=4.1.11`, `>=4.1.12` | `vitest > @vitest/mocker` (api, web) |
| `esbuild` | Moderate | Dev server bị website khác gửi request và đọc response | `>=0.25.0` | `drizzle-kit > @esbuild-kit/esm-loader > @esbuild-kit/core-utils > esbuild` |
| `vitest` | Moderate | Kéo theo `@vitest/mocker` | `>=4.1.12` | api, web |

Đánh giá: rủi ro chỉ phát sinh khi chạy test/dev server trên máy tin cậy; không ảnh hưởng người dùng Prod. Không nâng cấp trong Code Freeze; tạo PR riêng sau phát hành (nâng `vitest` lên bản vá, chạy lại toàn bộ test).

### 7.2 CI

- Cảnh báo Node 20 của GitHub Actions: đã xử lý, cả 3 workflow dùng `actions/setup-node@v4` với `node-version: 22`.
- `pnpm --filter web lint`: **0 error, 7 warning** (chủ yếu `react-hooks/exhaustive-deps` và `react(set-state-in-effect)` tại `Modal.tsx`, `DueDateBadge.tsx`, `CardChecklists.tsx`, `WorkspacePage.tsx`, `ProfilePage.tsx`, `TableFilters.tsx`). Không chặn phát hành; dọn sau.
- Đề xuất bổ sung: bước CI kiểm tra bundle có `VITE_API_URL` hợp lệ trước khi deploy.

---

## 8. Rủi ro tồn tại và việc tiếp theo

| Việc | Mức | Người làm | Thời điểm |
| --- | --- | --- | --- |
| Xác minh `VITE_API_URL` Prod và bundle đang chạy | High | Thuật | Trước khi duyệt deploy Prod |
| Chốt phương án token WebSocket không nằm trong query | Medium | Thắng + Thuật | Sau phát hành (PBI riêng) |
| Bỏ access token khỏi `localStorage`, refresh khi khởi động | High | Thuật | Sprint sau |
| Thêm CSP/security headers trên Vercel | Medium | Uyên | Sprint sau |
| Nâng cấp `vitest`/`tinypool` | Critical (dev) | Cả nhóm | Ngay sau phát hành |
| Dọn 6 warning lint | Low | Uyên + Thuật | Sprint sau |

---

## 9. Ký xác nhận

| Phần | Người phụ trách | Trạng thái | Ghi chú |
| --- | --- | --- | --- |
| Lưu token FE | Thuật | Đã rà soát | FE-01 chấp nhận có kiểm soát, follow-up |
| Biến môi trường FE | Thuật | Đã rà soát | Còn xác minh trên Vercel Prod |
| `VITE_API_URL` Prod | Thuật | Chờ quyền truy cập Vercel | Checklist mục 3.4 |
| XSS / phân quyền UI | Uyên | Chờ | Mục 4 |
| Backend | Thắng | Chờ | Mục 5 |
| Supabase RLS | Tâm | Chờ | Mục 6 |
| Báo cáo tổng kết + README | Khang | Chờ | `docs/project-report.md`, `README.md` |
