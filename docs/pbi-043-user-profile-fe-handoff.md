# API Contract — [PBI-043] Quản lý Hồ sơ cá nhân (FE Handoff)

Tài liệu giao tiếp Backend → Frontend (cho Thuật nối trang **Hồ sơ cá nhân**).

Tất cả endpoint yêu cầu header `Authorization: Bearer <accessToken>`.

---

## 1. Lấy thông tin hồ sơ hiện tại
- **Endpoint:** `GET /api/users/me`
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "id": "uuid",
      "email": "nguyenvana@example.com",
      "fullName": "Nguyễn Văn A",
      "name": "Nguyễn Văn A",
      "avatarUrl": "data:image/jpeg;base64,...",
      "isEmailVerified": true,
      "createdAt": "2026-11-19T00:00:00.000Z",
      "updatedAt": "2026-11-19T00:00:00.000Z"
    }
  }
  ```

---

## 2. Cập nhật tên hiển thị
- **Endpoint:** `PATCH /api/users/me`
- **Request body:** `{ "fullName": "John Doe" }` *(cũng chấp nhận `{ "name": "John Doe" }`)*
- **Response `200 OK`:** `{ "data": { ...profileDto } }`
- **Errors:**
  - `400`: `"Tên hiển thị không được để trống"` (hoặc `"Tên hiển thị tối đa 255 ký tự"`)

---

## 3. Đổi mật khẩu
- **Endpoint:** `PATCH /api/users/me/password` *(cũng hỗ trợ `POST /api/users/me/change-password`)*
- **Request body:**
  ```json
  {
    "oldPassword": "OldPass@123",
    "newPassword": "NewPass@456",
    "confirmPassword": "NewPass@456"
  }
  ```
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "accessToken": "<new-jwt-access-token>"
    }
  }
  ```
  > Lưu ý FE: Cập nhật lại `accessToken` mới trong Auth Store sau khi đổi mật khẩu thành công để phiên hiện tại tiếp tục dùng bình thường (các token cũ ở thiết bị khác sẽ tự hết hiệu lực).
- **Errors (`400`):**
  - `"Mật khẩu cũ không đúng"`
  - `"Mật khẩu mới và xác nhận mật khẩu không khớp"`
  - `"Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt."`

---

## 4. Upload Avatar (<= 2MB, JPG / PNG / WEBP)
- **Endpoint:** `POST /api/users/me/avatar`
- **Cách gửi (hỗ trợ cả 2):**
  1. **`multipart/form-data`** (`FormData` với field `avatar` hoặc `file`).
  2. **JSON:** `{ "dataUrl": "data:image/png;base64,..." }` *(hoặc `{ "avatar": "..." }`)*.
- **Response `200 OK`:** `{ "data": { ...profileDto } }` (với `avatarUrl` mới)
- **Errors (`400`):**
  - Quá 2MB: `"Kích thước ảnh không được vượt quá 2MB"`
  - Sai định dạng (không phải JPG/PNG/WEBP): `"Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP."`

---

## 5. Xóa Avatar (tùy chọn)
- **Endpoint:** `DELETE /api/users/me/avatar`
- **Response `200 OK`:** `{ "data": { ...profileDto } }` (với `avatarUrl: null`)
