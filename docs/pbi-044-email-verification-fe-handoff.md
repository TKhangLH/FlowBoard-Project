# API Contract — [PBI-044] Xác minh Email (FE Handoff)

Tài liệu giao tiếp Backend → Frontend (cho Thuật làm trang `/verify-email` và banner nhắc xác minh email kèm nút gửi lại).

Tất cả endpoint bên dưới yêu cầu header `Origin` hợp lệ và `Content-Type: application/json`.

---

## 1. Xác minh Email bằng Token
- **Endpoint:** `POST /api/auth/verify-email` *(cũng hỗ trợ `POST /auth/verify-email`)*
- **Request body:**
  ```json
  {
    "token": "<token-tu-query-url>"
  }
  ```
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "verified": true
    },
    "message": "Xác minh email thành công."
  }
  ```
- **Error `400 Bad Request`:**
  ```json
  {
    "error": {
      "message": "Token xác minh email không hợp lệ hoặc đã hết hạn."
    }
  }
  ```
  *(Xảy ra khi token sai, đã dùng rồi hoặc quá 10 phút).*

---

## 2. Gửi lại Email Xác minh (có Rate Limit)
- **Endpoint:** `POST /api/auth/resend-verification` *(cũng hỗ trợ `POST /auth/resend-verification`)*
- **Request body:**
  - Nếu người dùng **đã đăng nhập** (gửi kèm `Authorization: Bearer <accessToken>`): có thể gửi `{}` (BE tự lấy email theo user đang đăng nhập).
  - Hoặc truyền thẳng `{ "email": "nguyenvana@example.com" }`.
- **Response `200 OK`:**
  ```json
  {
    "data": null,
    "message": "Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn."
  }
  ```
- **Error `429 Too Many Requests` (vượt quá 3 lần / 15 phút):**
  - Header `Retry-After: <số giây cần chờ>`
  - Message: `"Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau."`

---

## 3. Tự động gửi Email khi Đăng ký
- Khi người dùng đăng ký thành công qua `POST /api/auth/register`, Backend tự động tạo token (hiệu lực 10 phút) và đẩy email xác minh chứa link `${EMAIL_APP_URL}/verify-email?token=<token>` vào hàng đợi `EmailService`.
- Field `user.isEmailVerified` trong phản hồi đăng nhập/đăng ký/`GET /api/users/me` dùng để hiển thị hoặc ẩn banner nhắc xác minh trên FE.
