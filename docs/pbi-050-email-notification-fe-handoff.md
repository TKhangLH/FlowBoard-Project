# PBI-050: Thông báo qua Email — Tài liệu API Contract cho FE

Tài liệu bàn giao API Backend cho màn hình **Cài đặt thông báo email** trong trang **Hồ sơ cá nhân** (FE - Thuật).

## 1. Lấy cài đặt thông báo email hiện tại

- **Endpoint:** `GET /api/users/me/notification-settings` (alias: `GET /api/users/me/email-notifications`)
- **Auth:** `Authorization: Bearer <accessToken>`
- **Response `200 OK`:**
```json
{
  "data": {
    "cardAssigned": true,
    "cardComment": true,
    "commentMention": true,
    "updatedAt": null
  }
}
```
> Mặc định tất cả các loại thông báo đều bật (`true`) cho người dùng mới.

## 2. Cập nhật cài đặt thông báo email

- **Endpoint:** `PATCH /api/users/me/notification-settings` (alias: `PATCH /api/users/me/email-notifications`)
- **Auth:** `Authorization: Bearer <accessToken>`
- **Request Body** (gửi một hoặc nhiều trường boolean):
```json
{
  "cardAssigned": false,
  "cardComment": true
}
```
- **Response `200 OK`:**
```json
{
  "data": {
    "cardAssigned": false,
    "cardComment": true,
    "commentMention": true,
    "updatedAt": "2026-11-20T12:00:00.000Z"
  },
  "message": "Cập nhật cài đặt thông báo email thành công"
}
```
- **Response `400 Bad Request`:** Khi body rỗng hoặc chứa trường không hợp lệ.
- **Response `401 Unauthorized`:** Khi chưa đăng nhập hoặc phiên hết hạn.

## 3. Hành vi tự động ở Backend (FE không cần gọi thêm API)
- Khi gán thành viên vào thẻ (`POST /api/cards/:id/assignees`) hoặc thêm bình luận mới (`POST /api/cards/:cardId/comments`), Backend tự động enqueue email thông báo cho các thành viên liên quan (trừ người thực hiện và người đã tắt loại thông báo tương ứng).
- Link trong nút **"Xem thẻ"** của email dẫn tới:
  `/boards/<boardId>?cardId=<cardId>&ref=email_notification`
- Nếu việc gửi email gặp sự cố, hành động chính (gán thẻ / bình luận) vẫn thành công bình thường.
