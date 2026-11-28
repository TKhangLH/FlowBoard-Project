# Đăng nhập Google trên local và máy chủ

FlowBoard dùng Google Identity Services để đăng nhập qua cửa sổ popup. Fastify xác minh Google ID token rồi cấp phiên FlowBoard. Web lấy Client ID công khai từ `/api/auth/google/config` lúc chạy.

## 1. Tạo OAuth Client ID

Trong **Google Auth Platform**, cấu hình **Branding** và **Audience**. Vào **Clients → Create client → Web application** rồi cấu hình **Authorized JavaScript origins**.

| Môi trường | Authorized JavaScript origins |
| --- | --- |
| Local với Vite | `http://localhost` và `http://localhost:5173` |
| Máy chủ | Origin HTTPS của web, ví dụ `https://flowboard.example.com` |

Nên tạo Client ID riêng cho từng môi trường. Có thể để trống **Authorized redirect URIs** vì FlowBoard dùng callback JavaScript. Chỉ cần cấu hình Client ID cho luồng đăng nhập này. [Thiết lập Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

## 2. Chạy local trên Windows

Chuẩn bị PostgreSQL local với schema FlowBoard hiện có. Mở PowerShell ở thư mục gốc và áp dụng hai migration bổ sung theo thứ tự. Nếu đã chạy `0023`, chỉ cần áp dụng `0024`. Thay `flowboard_local` và `flowboard` bằng tên database và role local của bạn.

```powershell
psql --host localhost --username flowboard --dbname flowboard_local --single-transaction --set=ON_ERROR_STOP=1 --file apps/api/drizzle/0023_google_identities.sql --file apps/api/drizzle/0024_google_identity_email.sql
```

Đặt Client ID của môi trường local, rồi chạy ứng dụng.

```powershell
$env:GOOGLE_CLIENT_ID = '<LOCAL_CLIENT_ID>'
$env:AUTH_ALLOWED_ORIGINS = 'http://localhost:5173'
$env:AUTH_COOKIE_SECURE = 'false'
pnpm dev
```

Mở `http://localhost:5173/` rồi chọn **Tiếp tục với Google**. Nếu Vite chạy cổng khác, cập nhật cổng trong cả Google Cloud lẫn `AUTH_ALLOWED_ORIGINS`. Chế độ `?data=mock` tiếp tục dùng đăng nhập mô phỏng.

## 3. Triển khai máy chủ với Docker Compose và Caddy

1. Trỏ DNS của tên miền về máy chủ và cho phép Caddy nhận kết nối ở cổng 80 và 443. Với máy chủ mới, thiết lập thông tin xác thực PostgreSQL và `JWT_SECRET` qua hệ thống cấu hình triển khai.
2. Thêm các giá trị sau vào cấu hình triển khai của Docker Compose, thay tên miền và Client ID bằng giá trị tương ứng.

   ```dotenv
   APP_DOMAIN=flowboard.example.com
   AUTH_ALLOWED_ORIGINS=https://flowboard.example.com
   AUTH_COOKIE_SECURE=true
   GOOGLE_CLIENT_ID=<PRODUCTION_CLIENT_ID>
   ```

3. Sau khi sao lưu database, áp dụng migration bổ sung vào database đích đã có schema FlowBoard. Nếu đã chạy `0023`, chỉ cần áp dụng `0024`. Với PostgreSQL trong Compose, chạy từ thư mục gốc trên Linux như sau.

   ```bash
   docker compose exec -T postgres sh -c 'exec psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --single-transaction --set=ON_ERROR_STOP=1' < apps/api/drizzle/0023_google_identities.sql
   docker compose exec -T postgres sh -c 'exec psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --single-transaction --set=ON_ERROR_STOP=1' < apps/api/drizzle/0024_google_identity_email.sql
   ```

   Nếu API dùng PostgreSQL bên ngoài Compose, áp dụng các file SQL vào database mà API thực sự kết nối, qua quy trình triển khai của môi trường đó. Lệnh `db:migrate` hiện tại chỉ dùng để đối chiếu baseline local.

4. Khởi động bản mới và nạp lại cấu hình Caddy.

   ```bash
   docker compose up -d --build
   docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
   ```

Nếu dùng reverse proxy khác, phục vụ web và `/api/*` dưới cùng một origin HTTPS và đặt `Cross-Origin-Opener-Policy: same-origin-allow-popups` trên trang web để hỗ trợ popup. API cần truy cập HTTPS tới `www.googleapis.com` để lấy khóa công khai dùng xác minh ID token. Khi đổi Client ID trong Compose, chạy `docker compose up -d api` để cập nhật container API. [Thiết lập header cho Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Xác minh Google ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

## Tài khoản và kiểm tra sau khi bật

- Người dùng mới có thể đăng ký trực tiếp qua tài khoản Gmail hoặc Google Workspace có email đã xác minh. Với tài khoản Google dùng email bên thứ ba, người dùng đăng ký FlowBoard bằng email trước rồi liên kết Google trong **Hồ sơ**. [Cách Google xác định quyền sở hữu email](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- Người dùng FlowBoard hiện có đăng nhập như trước, mở **Hồ sơ → Liên kết tài khoản Google** và chọn tài khoản Google có cùng email đã xác minh. Đăng xuất rồi chọn **Tiếp tục với Google** để kiểm tra vẫn vào đúng tài khoản và thấy các bảng cũ.
- Khi đã liên kết, **Hồ sơ** hiển thị email Google và trạng thái **Đã kết nối**. Người dùng có mật khẩu FlowBoard có thể chọn **Hủy liên kết** và tiếp tục đăng nhập bằng mật khẩu.
- Thử tải lại trang sau khi đăng nhập để xác nhận phiên vẫn hoạt động. Nếu nút báo chưa hỗ trợ, kiểm tra Client ID đã được cấp cho tiến trình API và API đã khởi động lại. Nếu Google báo origin chưa được cho phép, so khớp giao thức, hostname và cổng trên thanh địa chỉ với mục **Authorized JavaScript origins**.
