# PBI-006 — Chạy và kiểm thử auth

Người phụ trách: Bùi Hữu Tâm. Workspace PBI-007: Thuật. Ngày: 27/10/2026.

Phạm vi: login, refresh, logout, middleware. Không có public register/Google/verify/reset; không thay đổi Workspace/PBI-009. Mã đang chờ review, chưa commit. Thiết kế nền: [database-design-auth.md](database-design-auth.md); hợp đồng: [ke-hoach-api-dang-nhap.md](ke-hoach-api-dang-nhap.md).

## Biến cấu hình lúc chạy

API nạp cấu hình từ biến môi trường; entrypoint `apps/api/index.ts` thử `.env` tại thư mục làm việc rồi `.env` ở root repo nếu biến chưa được đặt. Không in hoặc ghi giá trị bí mật vào repo, command line, log hay chat. `JWT_SECRET` bắt buộc tối thiểu 32 ký tự ở mọi môi trường; dùng giá trị ngẫu nhiên đủ mạnh, không có fallback secret.

| Biến | Mặc định / ý nghĩa |
| --- | --- |
| `DATABASE_URL` | Bắt buộc cho server; kết nối PostgreSQL qua pg/Drizzle |
| `JWT_SECRET` | Bắt buộc; khóa HS256, không log |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `flowboard-api` / `flowboard-web` |
| `NODE_ENV` / `PORT` | development / 3001; cấp `PORT` qua môi trường process để ghi đè cổng |
| `AUTH_MAX_FAILURES` / `AUTH_LOCK_SECONDS` | **Tạm** 6 / 900 |
| `AUTH_ATTEMPT_RETENTION_SECONDS` | **Tạm** 604800 (7 ngày không hoạt động) |
| `AUTH_ATTEMPT_CLEANUP_INTERVAL_SECONDS` | **Tạm** 600; số nguyên 1–86400 |
| `AUTH_ATTEMPT_CLEANUP_BATCH_SIZE` | **Tạm** 500; số nguyên 1–1000 |
| `AUTH_ACCESS_TTL_SECONDS` / `AUTH_REFRESH_TTL_SECONDS` | **Tạm** 900 / 604800 |
| `AUTH_COOKIE_SECURE` | Mặc định true ở production, false ở local; production không cho false |
| `AUTH_COOKIE_SAME_SITE` | lax; none bắt buộc Secure, chỉ dùng khi topology cần |
| `AUTH_COOKIE_DOMAIN` | Không đặt mặc định (host-only); Path cố định `/` |
| `AUTH_ALLOWED_ORIGINS` | Danh sách origin HTTP(S) chính xác, ngăn bằng dấu phẩy; mặc định `http://localhost:5173`; production bắt buộc HTTPS |
| `ARGON2_MEMORY_COST` / `ARGON2_TIME_COST` / `ARGON2_PARALLELISM` | **Tạm** 19456 KiB / 2 / 1 |

Các thông số **tạm** cấu hình được, chờ lead review và không được coi là PO phê duyệt. Lead còn cần xác nhận topology cookie, giới hạn input (email 254, password 1024, tên local 200 ký tự), chi phí Argon2id, chính sách cleanup và nhu cầu vô hiệu hóa Access Token tức thời. Thay TTL không hồi tố các token đã phát.

## Lệnh tại root repo

Trên PowerShell chặn `pnpm.ps1`, dùng `pnpm.cmd` tương ứng. Workspace cho phép build riêng argon2 và esbuild; không bật build script tùy ý.

```text
pnpm install --frozen-lockfile
pnpm --filter @flowboard/api db:generate
pnpm --filter @flowboard/api db:migrate
pnpm --filter @flowboard/api user:local
pnpm --filter @flowboard/api dev
pnpm --filter @flowboard/api test
pnpm --filter @flowboard/api test:db
pnpm --filter @flowboard/api lint
pnpm --filter @flowboard/api typecheck
pnpm --filter @flowboard/api build
pnpm --filter @flowboard/api start
```

`db:generate` chỉ sinh SQL/snapshot từ schema, không kết nối DB. Server không tự chạy migration hoặc seed.

API mặc định chạy tại `http://localhost:3001`, có `GET /health` và `POST /api/auth/login`. Script `dev` của API chạy `tsx watch index.ts`, gọi `buildApp` để đăng ký cả health và auth. Pool PostgreSQL được khởi tạo sau khi nạp `.env`, tránh lấy `DATABASE_URL` quá sớm trong quá trình import module. Có thể ghi đè cổng trong PowerShell bằng `$env:PORT = '3002'` trước khi chạy `pnpm.cmd --filter @flowboard/api dev`; dùng `Remove-Item Env:PORT` khi muốn trở về mặc định.

Migration hiện dùng lịch sử auth `0000_lush_nick_fury`/`0001_old_the_spike` và `0002_workspace_auth_alignment.sql`. Migration mới bổ sung cột theo dõi khóa đăng nhập còn thiếu và tạo bảo đảm các bảng auth/workspace bằng `IF NOT EXISTS`; migration cũ `0000_initial.sql` có thao tác drop bảng nên không còn được journal áp dụng. Server không tự chạy migration hoặc seed.

`db:migrate` được bảo vệ: chỉ `NODE_ENV=development` với `DATABASE_URL` trỏ loopback (`localhost`, `127.0.0.1`, `::1`), database tên `flowboard_local` hoặc `flowboard_local_<suffix>`, và `AUTH_ALLOW_LOCAL_DATABASE=true`. Chế độ test dùng `NODE_ENV=test`, `AUTH_TEST_DATABASE_URL`, tên `flowboard_test` hoặc `flowboard_test_<suffix>`, cùng cờ opt-in. URL không được có query/fragment để tránh override host/database bằng tham số kết nối. Không chạy lệnh này với DB dùng chung hoặc production; không có lệnh migration production trong phạm vi này.

`user:local` chỉ cho `NODE_ENV=development` và DB local đã được guard nêu trên; nhận `AUTH_LOCAL_USER_EMAIL`, `AUTH_LOCAL_USER_NAME`, `AUTH_LOCAL_USER_PASSWORD` qua biến môi trường. Mật khẩu phải >=8 ký tự, có hoa/thường/số/ký tự đặc biệt; băm Argon2id trước insert. Không ghi đè user trùng email, không in thông tin tài khoản. EmailVerifiedAt để NULL. Xóa các biến chứa thông tin local khỏi phiên terminal sau khi dùng. Fixture không được tự tạo lúc server khởi động hoặc đưa vào production.

## Kiểm thử và giới hạn kiểm chứng

`test` chạy API qua `app.inject()` với repository giả có rollback, dùng Argon2id/JWT thật, cấu hình và fixture tổng hợp. Vitest đặt `envDir: false` để tắt Vite tự nạp file môi trường. Lệnh này không chứng minh khóa/transaction PostgreSQL.

`test:db` yêu cầu `NODE_ENV=test` (Vitest thiết lập), `AUTH_TEST_DATABASE_URL` trỏ PostgreSQL loopback test riêng và `AUTH_ALLOW_LOCAL_DATABASE=true`. Người chạy phải cung cấp DB test trống/riêng, role có quyền tạo schema. Suite tạo schema tên ngẫu nhiên, dùng migration Drizzle thật trong schema đó, rồi xóa đúng schema do suite tạo. Không dùng `DATABASE_URL` làm fallback. Nếu thiếu cấu hình/DB, suite thất bại rõ ràng, không báo pass hoặc âm thầm bỏ qua. Không in URL/credential/error driver ra log.

Suite DB kiểm tra unique email đồng thời, sáu lượt sai đồng thời cho email có/không có, login đúng đua với ngưỡng khóa, refresh đồng thời/replay, logout đua refresh và lỗi ghi DB bằng trigger trong schema test. Không sửa expectation chỉ để pass.

Kết quả cập nhật ngày 28/10/2026:

| Kiểm tra | Kết quả | Nguồn ghi nhận |
| --- | --- | --- |
| API/unit (`test`) | 52/52 pass | Chạy sau khi đồng bộ lại auth service/repository; repository giả, không kết nối PostgreSQL |
| Lint, typecheck, build API | Pass | Chạy sau khi sửa tích hợp |
| PostgreSQL (`test:db`) | **11/11 pass, không skip** | Tâm xác nhận đã chạy trên PostgreSQL local riêng |

11 ca PostgreSQL gồm các luồng transaction/đồng thời và ba ca bổ sung về cleanup, bỏ qua hàng đang khóa và race với login. Kết quả PostgreSQL được ghi nhận từ báo cáo của Tâm; Codex không chạy lại hoặc kết nối DB trong lần cập nhật tài liệu này. Kết quả này không thay cho kiểm thử database dùng chung/production, chạy server với DB thật hoặc công cụ tạo tài khoản local riêng; chưa có kết quả các bước đó được cung cấp.

## Cleanup login_attempts

Job chỉ khởi tạo sau khi server listen; lần dọn đầu tiên sau một chu kỳ cấu hình, không tự migrate/seed. Mỗi tick dọn tối đa một lô hàng có `updated_at < now - retention` và không còn khóa hiệu lực. SQL chọn theo index thời gian, khóa `FOR UPDATE SKIP LOCKED` và DELETE trong cùng câu lệnh. Login dùng upsert-returning có khóa hàng để phối hợp với cleanup. Khi đóng app, dừng timer và đợi lô đang chạy trước khi đóng Pool. Log chỉ event/tổng hàng xóa, không định danh hoặc lỗi driver.

Không dọn hàng đang khóa, mới hoạt động hoặc đúng biên TTL. Không sửa bộ đếm users hoặc lịch sử refresh. User thật vẫn giữ số lần sai trên users khi hàng attempt được dọn; định danh không có user bắt đầu lại số đếm sau khi lịch sử quá TTL bị xóa. Các thông số và hành vi retention này chờ lead review, chưa được coi là PO duyệt. TTL không đặt trần cứng dung lượng; cần theo dõi số hàng xóa/backlog, và chốt limiter IP nếu lượng định danh mới vượt khả năng dọn. Migration `0001_old_the_spike.sql` chỉ thêm index cleanup và đã được kiểm thử qua suite `test:db` trong schema PostgreSQL local riêng theo kết quả Tâm cung cấp.

## Tích hợp FE và PBI-007

FE gửi `credentials: 'include'` cho login/refresh/logout, Content-Type JSON cho login; trình duyệt gửi Origin đúng allowlist. Client dòng lệnh cũng phải gửi Origin tường minh. Web lưu Access Token qua auth store với bộ nhớ trình duyệt và gửi `Authorization: Bearer <access-token>` cho API nghiệp vụ. Refresh Token chỉ qua Set-Cookie HttpOnly, không JSON/localStorage. Chỉ gọi refresh single-flight; replay cookie cũ thu hồi toàn family, kể cả trường hợp hai request cùng lúc. Cần lead review hành vi retry khi response rotation bị mất.

CORS cho phép GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS để các module CRUD tích hợp trên cùng API; expose `Retry-After` để FE đọc header của response 429. Origin allowlist và credentials giữ nguyên. Request bị khóa được kiểm tra trước khi gọi Argon2id, kể cả khi không có user; các request không bị khóa vẫn chạy dummy verify nếu thiếu user/hash.

Middleware đã được gắn trên instance trả từ `buildApp`; Thuật đăng ký route/plugin trên cùng app:

```ts
app.get('/example', { preHandler: app.authenticate }, async request => {
  return { userId: request.userId };
});
```

Đoạn trên chỉ là ví dụ tài liệu, không thêm endpoint Workspace. Middleware xác thực JWT access và user còn tồn tại, rồi gán `request.userId` từ `sub`. Không chấp nhận refresh JWT hoặc cookie làm access. Khi logout, family refresh bị thu hồi nhưng Access Token còn hiệu lực tới exp. `/health` giữ response `{ "status": "FlowBoard API is running" }`, không truy vấn DB; đây là liveness, không phải DB readiness.

Nguồn kỹ thuật đối chiếu: [Fastify CORS](https://github.com/fastify/fastify-cors), [PostgreSQL SELECT và SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.htm), [Drizzle migrations](https://orm.drizzle.team/docs/migrations).
