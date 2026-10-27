# Kế hoạch API Đăng nhập (PBI-006 / Issue #44)

Người phụ trách: Bùi Hữu Tâm · Cập nhật: 27/10/2026 · Trạng thái: Mã triển khai chờ review; thông số tạm chờ lead review, chưa được PO phê duyệt.

Căn cứ: `docs/database-design-auth.md`, `docs/features/dang_nhap.feature`, `AGENTS.md`.
Thiết kế nền là `docs/database-design-auth.md`; tài liệu này giữ hợp đồng endpoint/request/response. Hướng dẫn chạy và giới hạn kiểm chứng: `docs/auth-development.md`.

## 1. Phạm vi

**Phạm vi triển khai hiện tại:** đăng nhập email/mật khẩu, cấp phiên, đăng xuất, làm mới token, middleware xác thực và công cụ tạo tài khoản local/test riêng. Chưa triển khai đăng ký công khai, Google, xác minh email hoặc quên/đặt lại mật khẩu. Giữ hợp đồng tương lai bên dưới, không đăng ký các route đó vào server hiện tại.

**Ngoài phạm vi:** Workspace, Board, Card. API Workspace lấy `user.id` từ phiên đã xác thực; không thiết kế endpoint Workspace trong file này.

Quyết định kiến trúc: tự quản lý auth trên Fastify + PostgreSQL + Drizzle + Zod + Vitest. Không dùng dịch vụ auth bên ngoài trong Sprint này.

## 2. Ánh xạ dữ liệu (theo `database-design-auth.md`)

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

Không thêm `google_id`, `is_verified`, `reset_token` thô vào `users`. Schema hiện tại gồm `users`, `refresh_tokens` và `login_attempts`; chưa tạo bảng Google/action token.

Quy tắc mật khẩu (tầng ứng dụng, Zod): tối thiểu 8 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt. Không CHECK trên hash.

## 3. Tiền đề bảo mật chung

- Mọi lỗi validation: HTTP 400, `message` lấy từ scenario (gắn field khi FE cần).
- Không trả `password_hash`, token reset/verify gốc, hay JWT secret trong JSON/log.
- So khớp mật khẩu bằng Argon2id verify. Nếu user không tồn tại hoặc `password_hash` NULL: vẫn chạy verify với hash giả để hạn chế khác biệt thời gian, rồi trả cùng thông báo.
- Email không phân biệt hoa thường theo đề xuất thiết kế DB (cần nhóm xác nhận; API làm theo đề xuất đó).

## 4. Phiên đăng nhập hiện tại

JWT HS256 với `sub`, `jti`, `iat`, `exp`, `iss`, `aud`, `token_use`. Kiểm tra thuật toán cố định, chữ ký, claims và thời hạn. Các giá trị TTL/khóa dưới đây cấu hình được, **chờ lead review, chưa được PO phê duyệt**.

| Thành phần | Đề xuất | Lý do |
| --- | --- | --- |
| Access token | JWT HS256, `sub` = `users.id`, `token_use=access`, 15 phút | Trả `accessToken` trong JSON; FE giữ trong bộ nhớ và gửi Bearer |
| Refresh token | JWT HS256, `token_use=refresh`, 7 ngày | Chỉ qua cookie `refresh_token`, không trả JSON |
| Cookie | HttpOnly, Secure bắt buộc production, SameSite theo topology (mặc định Lax), Path=/, Domain tùy cấu hình | FE dùng `credentials: 'include'`; không có cookie access_token |
| Rotation | Lưu SHA-256 JWT refresh, đánh dấu token cũ đã dùng, tạo token mới cùng family trong transaction | Tái dùng token cũ thu hồi cả family; FE phải gọi refresh single-flight, không retry cookie cũ sau thành công |
| Đăng xuất | Thu hồi family hiện tại rồi xóa cookie cùng Path/Domain | Access Token vẫn hợp lệ tới exp; chưa có denylist |
| Chặn đăng nhập | Sai thứ 6 khóa 15 phút; 429 + Retry-After, cùng message chung | Áp dụng cùng bộ đếm cho email tồn tại và không tồn tại bằng login_attempts |

`JWT_SECRET` chỉ lấy từ biến môi trường; không đưa giá trị thật vào repo. Production từ chối khởi động nếu secret thiếu hoặc quá ngắn.

Sau đăng nhập thành công: set cookie refresh + body:

```json
{
  "user": {
    "id": "<uuid>",
    "email": "valid@example.com",
    "name": "Nguyễn Văn A",
    "isEmailVerified": false
  },
  "accessToken": "<jwt>"
}
```

`name` map từ `full_name`; `isEmailVerified` phản ánh `email_verified_at !== NULL`, không tự gán true khi xác minh đang tắt. Chưa có FE auth trong nhánh hiện tại; giữ cấu trúc User đã đề xuất để FE tích hợp.

## 5. Hợp đồng endpoint

Base path: `/api/auth`. Login dùng Content-Type `application/json`. Cả ba endpoint hiện tại yêu cầu `Origin` khớp chính xác allowlist (kể cả client dòng lệnh), response `Cache-Control: no-store`. Cookie có credentials và CORS origin tường minh. Origin thiếu/sai trả 403; lỗi DB trả 503 chung, không phát token/cookie thành công. Body lỗi là `{ "message": "..." }`.

CORS cho tích hợp CRUD cho phép GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS và expose `Retry-After` để FE đọc thời gian chờ trên response 429. Giữ origin allowlist, credentials và allowed headers Content-Type/Authorization; không thêm endpoint CRUD hoặc thay đổi Workspace.

### 5.1 `POST /api/auth/register` — hợp đồng tương lai, chưa triển khai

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
5. Nếu xác minh email **tắt**: giữ `email_verified_at = NULL`, cấp phiên, **201**, tự đăng nhập; `isEmailVerified=false`.
6. Nếu xác minh email **bật**: `email_verified_at` để NULL; tạo `user_action_tokens` purpose `verify_email`; gửi email (hoặc mailer giả trong test); **201** không cấp phiên, message `Vui lòng kiểm tra email của bạn để xác minh tài khoản.`

Lỗi khác:

| Điều kiện | HTTP | Message |
| --- | --- | --- |
| Email không hợp lệ | 400 | `Vui lòng nhập email hợp lệ.` |
| Mật khẩu yếu | 400 | `Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.` |
| Xác nhận mật khẩu không khớp | 400 | `Xác nhận mật khẩu không khớp.` |

Hai request trùng email cùng lúc: DB unique thắng; API map thành 409 cùng message email đã dùng.

### 5.2 `POST /api/auth/login`

Body (giữ hợp đồng đề xuất cho FE):

```json
{
  "email": "valid@example.com",
  "password": "ValidPass@123"
}
```

Luồng:

1. Zod: email trim + chữ thường, hợp lệ, tối đa 254 ký tự; password không rỗng, tối đa 1024 ký tự, không trim hoặc bắt chính sách mạnh lúc đăng nhập. Body chỉ nhận hai field trên. Email sai trả 400 `Vui lòng nhập email hợp lệ.`; lỗi body/password khác trả 400 `Email hoặc mật khẩu không hợp lệ.`
2. Tìm `users` theo email đã chuẩn hóa.
3. Verify hash. User không có / sai mật khẩu / `password_hash` NULL → **401**, message `Email hoặc mật khẩu không đúng. Vui lòng thử lại.`
4. Hiện chưa bật/triển khai xác minh email: không chặn user có `email_verified_at=NULL`. Hợp đồng tương lai khi được duyệt bật xác minh: **403**, message `Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn.`, `resendVerificationAvailable: true`.
5. Thành công → **200**, cấp phiên như mục 4.

Sai lần 1–5 trả 401; lần sai thứ 6 và mọi yêu cầu trong thời gian khóa (kể cả mật khẩu đúng) trả 429 kèm `Retry-After` số giây còn lại. Cả hai dùng `Email hoặc mật khẩu không đúng. Vui lòng thử lại.` Email không tồn tại dùng cùng quy tắc. Hết khóa reset trước lượt mới; thành công reset; gọi tiếp không kéo dài khóa.

Request đang khóa được từ chối trước Argon2id verify (thật hoặc dummy). Cleanup attempt cũ có retention cấu hình được; không xóa bộ đếm trên users. Email không tồn tại bắt đầu lại lịch sử sau khi hàng idle hết retention bị dọn; xem thiết kế nền và hướng dẫn vận hành.

### 5.3 `POST /api/auth/logout`

Không body. **204**. Thu hồi family theo cookie refresh hợp lệ rồi xóa cookie. Thiếu/sai/hết hạn cookie vẫn 204, idempotent. Lỗi ghi DB trả 503 và không giả báo logout thành công.

### 5.4 `POST /api/auth/refresh`

Đọc cookie `refresh_token`. Token thiếu/sai/hết hạn/thu hồi/đã dùng → **401** `{ "message": "Phiên đăng nhập không hợp lệ hoặc đã hết hạn." }`, xóa cookie. Hợp lệ → rotation, **200** `{ "accessToken": "..." }` và Set-Cookie refresh mới. Không nhận Refresh Token trong JSON. Replay thu hồi family phải được commit kể cả khi trả 401.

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
- Thành công (khi được triển khai): cập nhật `password_hash`, gắn `used_at` trong cùng transaction, **200**, `Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập.` Không tự đăng nhập. Đề xuất thu hồi toàn bộ refresh family; chính sách Access Token cũ cần lead chốt.

### 5.7 Xác minh email — tùy chọn

Cấu hình dự kiến `AUTH_REQUIRE_EMAIL_VERIFICATION` dành cho giai đoạn mở rộng; hiện chưa triển khai cờ hoặc route xác minh. Email chưa xác minh vẫn giữ NULL và không bị chặn chỉ vì chức năng xác minh chưa có.

Khi bật: `POST /api/auth/verify-email` `{ "token" }` và `POST /api/auth/resend-verification` `{ "email" }` (cùng nguyên tắc không lộ email có tồn tại). Không đánh dấu mọi user là đã xác minh để né requirement.

## 6. Thứ tự triển khai đề xuất

1. Migration Drizzle cho `users`, `refresh_tokens`, `login_attempts`, chỉ chạy DB local/test riêng.
2. Zod + Argon2id + login/refresh/logout; không tạo đăng ký công khai.
3. Middleware `app.authenticate`, `request.userId` từ `sub`; giữ GET /health.
4. Vitest API với fixture giả; suite PostgreSQL riêng kiểm chứng transaction/race và rollback lỗi ghi DB.
5. Sau khi phạm vi mở rộng được duyệt mới thêm register/Google/verify/reset.

Workspace API (PBI-007) phụ thuộc bước 2: mọi request Workspace đọc `sub` từ access token.

## 7. Ca kiểm thử

1. Login hợp lệ, email chuẩn hóa, User đúng shape; không lộ hash/refresh trong JSON; email chưa xác minh vẫn false.
2. Sai mật khẩu/email không tồn tại/hash NULL dùng cùng lỗi; biên 5/6, Retry-After, hết khóa và reset.
3. JWT sai chữ ký/thuật toán/issuer/audience/sub/token_use/thời hạn bị từ chối; middleware cung cấp userId và từ chối user bị xóa.
4. Refresh rotation/replay/thu hồi/expiry, logout idempotent, cookie HttpOnly/Secure/SameSite/Path/Domain, Origin/CORS.
5. Lỗi ghi DB không cấp token/cookie; rollback trạng thái login và tiêu thụ refresh.
6. Suite PostgreSQL thật: unique email đồng thời, lượt sai đồng thời, login đúng đua với lần sai thứ 6, rotation đồng thời, logout đua rotation, lỗi trigger DB và migration idempotent.
7. Register/Google/verify/reset là hợp đồng giữ cho giai đoạn sau, chưa tuyên bố nghiệm thu.

## 8. Giới hạn thay đổi hiện tại

Không sửa Workspace/PBI-009; không chạy migration DB dùng chung/production; không tự add/commit/push/mở PR hoặc đồng bộ main. File `auth_implementation_plan.md` là tài liệu cũ; dùng `docs/database-design-auth.md` làm thiết kế nền. Kết quả PostgreSQL phải được báo riêng với test repository giả.

Refs #44
