# Kế hoạch API Đăng nhập (PBI-006 / Issue #44)

Người phụ trách: Thuật · Ngày: 26/10/2026 · Trạng thái: Đề xuất để triển khai.

Căn cứ: `docs/database-design.md`, `docs/features/dang_nhap.feature`, `AGENTS.md`.
Không thay thế thiết kế database; tài liệu này chốt hợp đồng API và phiên đăng nhập mà mục 6.3 của thiết kế DB còn để trống.

## 1. Phạm vi

**Trong phạm vi PBI-006 (backend):** đăng ký email/mật khẩu, đăng nhập email/mật khẩu, cấp phiên, đăng xuất, làm mới token. Google, xác minh email và quên/đặt lại mật khẩu nằm trong file Gherkin nên được ghi hợp đồng API đầy đủ, nhưng chỉ viết mã sau khi Sprint chốt từng nhóm (mục 7 của thiết kế DB).

**Ngoài phạm vi:** Workspace, Board, Card. API Workspace lấy `user.id` từ phiên đã xác thực; không thiết kế endpoint Workspace trong file này.

Quyết định kiến trúc: tự quản lý auth trên Fastify + PostgreSQL + Drizzle + Zod + Vitest. Không dùng dịch vụ auth bên ngoài trong Sprint này.

## 2. Ánh xạ dữ liệu (theo `database-design.md`)

Đăng nhập bằng email, không dùng `account_name`. Email là định danh chính; chuẩn hóa `trim` + chữ thường trước lưu và trước tìm. UNIQUE index trên `lower(btrim(email))` do DB bảo đảm, API chỉ dùng để trả thông báo thân thiện.

| Nhu cầu API | Cột / bảng | Ghi chú |
| --- | --- | --- |
| Định danh người dùng | `users.id` UUID | Sinh phía ứng dụng (`crypto.randomUUID`) |
| Họ tên | `users.full_name` | NOT NULL, trim, không rỗng |
| Email đăng nhập | `users.email` | NOT NULL, chuẩn hóa, unique theo quy tắc trên |
| Kiểm tra mật khẩu | `users.password_hash` | Argon2id; không lưu mật khẩu gốc / xác nhận mật khẩu |
| Tài khoản chỉ Google | `password_hash` NULL | Đăng nhập mật khẩu phải thất bại an toàn, cùng thông báo chung |
| Đã xác minh email | `users.email_verified_at` | NULL = chưa xác minh; không chặn đăng nhập khi cấu hình xác minh đang tắt |
| Liên kết Google | `user_identities` | `provider` + `provider_subject`; không tự liên kết vì trùng email |
| Token xác minh / reset | `user_action_tokens` | Chỉ lưu `token_hash`; `purpose` = `verify_email` \| `reset_password` |

Không thêm `google_id`, `is_verified`, `reset_token` thô vào `users`. Không thêm bảng session vào schema lõi ở Sprint 1 (xem mục 4).

Quy tắc mật khẩu (tầng ứng dụng, Zod): tối thiểu 8 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt. Không CHECK trên hash.

## 3. Tiền đề bảo mật chung

- Mọi lỗi validation: HTTP 400, `message` lấy từ scenario (gắn field khi FE cần).
- Không trả `password_hash`, token reset/verify gốc, hay JWT secret trong JSON/log.
- So khớp mật khẩu bằng Argon2id verify. Nếu user không tồn tại hoặc `password_hash` NULL: vẫn chạy verify với hash giả để hạn chế khác biệt thời gian, rồi trả cùng thông báo.
- Email không phân biệt hoa thường theo đề xuất thiết kế DB (cần nhóm xác nhận; API làm theo đề xuất đó).

## 4. Đề xuất phiên đăng nhập (phần DB chưa chốt)

Không bảng `sessions` / refresh token ở schema lõi Sprint 1.

| Thành phần | Đề xuất | Lý do |
| --- | --- | --- |
| Access token | JWT HS256, `sub` = `users.id`, `typ` = `access`, hết hạn 15 phút | Đủ gọi API sau đăng nhập; thời hạn ngắn giảm rủi ro lộ token |
| Refresh token | JWT HS256, `typ` = `refresh`, hết hạn 7 ngày | Gia hạn phiên không bắt đăng nhập lại; chưa thu hồi phía server |
| Lưu trữ | Cookie `httpOnly`, `Secure` (production), `SameSite=Lax`, `Path=/` | Giảm XSS so với localStorage; FE vẫn có thể nhận `accessToken` trong body nếu store hiện tại cần |
| Cookie | `access_token`, `refresh_token` | Tên cố định cho FE và reverse proxy |
| Đăng xuất | Xóa cookie | Stateless JWT: token cũ còn hạn vẫn dùng được đến khi hết hạn |
| Thu hồi | Hoãn | Khi có yêu cầu “đăng xuất mọi thiết bị” mới thêm bảng refresh token hash |

`JWT_SECRET` chỉ lấy từ biến môi trường; không đưa giá trị thật vào repo. Production từ chối khởi động nếu secret thiếu hoặc quá ngắn.

Sau đăng nhập/đăng ký thành công (khi không bắt buộc xác minh): set cookie + body:

```json
{
  "user": {
    "id": "<uuid>",
    "email": "valid@example.com",
    "name": "Nguyễn Văn A",
    "isEmailVerified": true
  },
  "accessToken": "<jwt>"
}
```

`name` map từ `full_name` để khớp kiểu User phía FE.

## 5. Hợp đồng endpoint

Base path: `/api/auth`. Content-Type: `application/json`.

### 5.1 `POST /api/auth/register`

Body:

```json
{
  "fullName": "Nguyễn Văn A",
  "email": "nguyenvana@example.com",
  "password": "Matkhau@123",
  "confirmPassword": "Matkhau@123"
}
```

Luồng:

1. Zod: `fullName` trim không rỗng; email hợp lệ; mật khẩu đúng chính sách; `password === confirmPassword`.
2. Chuẩn hóa email.
3. Nếu email đã có → **409**, message `Email này đã được sử dụng. Bạn có muốn đăng nhập không?`, không insert.
4. Băm mật khẩu Argon2id; insert `users` (`password_hash` NOT NULL cho luồng này).
5. Nếu xác minh email **tắt**: ghi `email_verified_at = now()`, cấp phiên, **201**, tự đăng nhập (scenario đăng ký thành công).
6. Nếu xác minh email **bật**: `email_verified_at` để NULL; tạo `user_action_tokens` purpose `verify_email`; gửi email (hoặc mailer giả trong test); **201** không cấp phiên, message `Vui lòng kiểm tra email của bạn để xác minh tài khoản.`

Lỗi khác:

| Điều kiện | HTTP | Message |
| --- | --- | --- |
| Email không hợp lệ | 400 | `Vui lòng nhập email hợp lệ.` |
| Mật khẩu yếu | 400 | `Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.` |
| Xác nhận mật khẩu không khớp | 400 | `Xác nhận mật khẩu không khớp.` |

Hai request trùng email cùng lúc: DB unique thắng; API map thành 409 cùng message email đã dùng.

### 5.2 `POST /api/auth/login`

Body (khớp FE hiện tại):

```json
{
  "email": "valid@example.com",
  "password": "ValidPass@123"
}
```

Luồng:

1. Zod: email hợp lệ, password không rỗng (không bắt chính sách mạnh lúc đăng nhập).
2. Tìm `users` theo email đã chuẩn hóa.
3. Verify hash. User không có / sai mật khẩu / `password_hash` NULL → **401**, message `Email hoặc mật khẩu không đúng. Vui lòng thử lại.`
4. Nếu xác minh **bật** và `email_verified_at` NULL → **403**, message `Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn.`, `resendVerificationAvailable: true`.
5. Thành công → **200**, cấp phiên như mục 4.

Không tiết lộ email có tồn tại hay không.

### 5.3 `POST /api/auth/logout`

Không body. **204**. Xóa cookie phiên. Idempotent.

### 5.4 `POST /api/auth/refresh`

Đọc cookie `refresh_token`. Token sai/hết hạn → **401**. Hợp lệ → cấp cặp token mới, **200** `{ "accessToken": "..." }`.

### 5.5 Google — chỉ sau khi Sprint bật

Tách hai intent vì thiết kế DB cấm tự tạo user khi đăng nhập Google chưa liên kết.

`POST /api/auth/google` body:

```json
{
  "idToken": "<google-id-token>",
  "mode": "login"
}
```

`mode`: `login` (mặc định) | `register`.

Backend tự verify `idToken` với Google (audience = client id cấu hình). Không tin payload do client tự gửi.

| Tình huống | Hành vi |
| --- | --- |
| Token không hợp lệ | 401, không lộ chi tiết Google |
| `mode=login` và đã có `user_identities` (google, sub) | 200, cấp phiên |
| `mode=login` và chưa liên kết | 401, message `Tài khoản Google của bạn chưa được liên kết với FlowBoard. Vui lòng đăng nhập bằng email & mật khẩu hoặc tạo tài khoản mới.` — không tạo user |
| `mode=register` và chưa có identity, email chưa dùng | Tạo `users` (`password_hash` NULL, `email_verified_at = now()` vì Google đã xác minh email), insert identity, 201, cấp phiên |
| `mode=register` và email đã thuộc user khác | 409; không tự gắn Google vào tài khoản cũ |
| Chưa cấu hình Google client | 503, message cấu hình chưa sẵn sàng |

Liên kết Google vào tài khoản email có sẵn: chưa có scenario; không làm ngầm. Endpoint liên kết sẽ cần phiên đã đăng nhập, làm sau.

### 5.6 Quên / đặt lại mật khẩu — chỉ sau khi Sprint bật

`POST /api/auth/forgot-password` `{ "email": "..." }`

- Luôn **200**, cùng message: `Nếu email bạn đã nhập có trong hệ thống, chúng tôi đã gửi một liên kết đặt lại mật khẩu đến địa chỉ đó.`
- Email tồn tại: vô hiệu hóa token `reset_password` cũ chưa dùng (đề xuất), tạo token mới, lưu hash, `expires_at` (đề xuất 1 giờ), gửi mail chứa token gốc.
- Email không tồn tại: không gửi mail, không lộ khác biệt trên API.

`POST /api/auth/reset-password`

```json
{
  "token": "<token-goc-tu-email>",
  "password": "NewSecurePass@789",
  "confirmPassword": "NewSecurePass@789"
}
```

- Token hash không khớp / hết hạn / đã `used_at` → **400**, `Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.`
- Mật khẩu yếu → **400**, cùng message chính sách mật khẩu.
- Thành công: cập nhật `password_hash`, gắn `used_at` trong cùng transaction, **200**, `Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập.` Không tự đăng nhập. Sprint 1 không thu hồi JWT cũ (stateless).

### 5.7 Xác minh email — tùy chọn

Bật/tắt bằng cấu hình `AUTH_REQUIRE_EMAIL_VERIFICATION` (true/false). Mặc định **tắt** để scenario đăng ký thành công được tự đăng nhập.

Khi bật: `POST /api/auth/verify-email` `{ "token" }` và `POST /api/auth/resend-verification` `{ "email" }` (cùng nguyên tắc không lộ email có tồn tại). Không đánh dấu mọi user là đã xác minh để né requirement.

## 6. Thứ tự triển khai đề xuất

1. Migration Drizzle: bảng `users` đúng mục 3 thiết kế DB.
2. Zod schema + Argon2id + `POST /register`, `POST /login`, `POST /logout`, `POST /refresh`.
3. Vitest qua `app.inject()` với repository giả, không cần đọc secret hay DB thật trong unit test.
4. Sau khi PO chốt Sprint: migration `user_identities` / `user_action_tokens`, rồi Google hoặc reset.

Workspace API (PBI-007) phụ thuộc bước 2: mọi request Workspace đọc `sub` từ access token.

## 7. Ca kiểm thử API (map mục 8 thiết kế DB, phần auth)

1. Đăng ký hợp lệ: DB chỉ có hash; response không chứa hash.
2. Hai đăng ký cùng email: một thành công, một 409.
3. Email khác hoa/khoảng trắng được chuẩn hóa cùng một tài khoản.
4. Sai mật khẩu và email không tồn tại: cùng 401, cùng message.
5. `password_hash` NULL: đăng nhập mật khẩu 401 giống trên.
6. Xác minh tắt: đăng ký xong có phiên; `email_verified_at` khác NULL.
7. Xác minh bật: đăng ký không có phiên; login 403; có cờ gửi lại email.
8. (Khi bật Google) login chưa liên kết không tạo user; register tạo identity theo `provider_subject`.
9. (Khi bật reset) email có/không có cùng message 200; token hết hạn/dùng lại thất bại; mật khẩu yếu không đổi hash.

## 8. Việc không làm trong PR kế hoạch này

Không viết migration, không sửa schema, không commit mã API. File `auth_implementation_plan.md` ở root (account_name, google_id trên `users`) **không** dùng làm nguồn sự thật sau khi đã có `docs/database-design.md`.

Refs #44
