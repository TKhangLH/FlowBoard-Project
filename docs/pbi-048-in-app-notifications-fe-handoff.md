# PBI-048: Trung tâm thông báo Realtime — Tài liệu API Contract cho FE

Tài liệu bàn giao API & WebSocket events cho biểu tượng chuông, badge số chưa đọc, pop-up thông báo nhanh và trang **Trung tâm thông báo** (FE - Thuật).

---

## 1. REST API

Tất cả endpoint đều yêu cầu `Authorization: Bearer <accessToken>`.

### 1.1 Lấy danh sách thông báo (có phân trang & lọc)
- **Endpoint:** `GET /api/notifications?limit=20&offset=0&status=all`
  - `limit`: `1..100` (mặc định `20`)
  - `offset`: `>= 0` (mặc định `0`)
  - `status`: `'all'` | `'unread'` | `'read'` (mặc định `'all'`)
- **Response `200 OK`:**
```json
{
  "data": {
    "items": [
      {
        "id": "uuid",
        "userId": "uuid",
        "actorUserId": "uuid | null",
        "type": "card_assigned | card_comment | comment_mention | invitation | due_soon",
        "title": "Bạn được gán vào thẻ mới",
        "message": "Admin User đã gán bạn vào thẻ 'Thiết kế giao diện Đăng nhập'",
        "boardId": "uuid | null",
        "cardId": "uuid | null",
        "commentId": "uuid | null",
        "isRead": false,
        "readAt": null,
        "createdAt": "2026-11-24T10:00:00.000Z"
      }
    ],
    "total": 12,
    "unreadCount": 3,
    "limit": 20,
    "offset": 0,
    "hasMore": false
  }
}
```

### 1.2 Lấy số lượng thông báo chưa đọc (cho badge chuông)
- **Endpoint:** `GET /api/notifications/unread-count`
- **Response `200 OK`:**
```json
{ "data": { "unreadCount": 3 } }
```

### 1.3 Đánh dấu 1 thông báo là đã đọc
- **Endpoint:** `PATCH /api/notifications/:id/read`
- **Response `200 OK`:**
```json
{
  "data": { "id": "uuid", "isRead": true, "readAt": "2026-11-24T10:05:00.000Z" },
  "message": "Đã đánh dấu thông báo là đã đọc."
}
```

### 1.4 Đánh dấu tất cả thông báo là đã đọc
- **Endpoint:** `PATCH /api/notifications/read-all`
- **Response `200 OK`:**
```json
{
  "data": { "updatedCount": 3 },
  "message": "Đã đánh dấu tất cả thông báo là đã đọc."
}
```

---

## 2. Sự kiện WebSocket Realtime (dùng chung kết nối PBI-031 `/ws` hoặc `/ws/boards/:boardId`)

Khi người dùng đang mở bất kỳ kết nối WebSocket hợp lệ nào, Backend tự đẩy ngay:

1. **Có thông báo mới:**
```json
{
  "type": "notification:new",
  "notification": { "...InAppNotificationDto..." },
  "unreadCount": 4,
  "timestamp": "2026-11-24T10:01:00.000Z"
}
```
2. **Đồng bộ khi đánh dấu đã đọc ở tab khác:**
```json
{ "type": "notification:read", "notificationId": "uuid", "unreadCount": 3, "timestamp": "..." }
{ "type": "notification:read_all", "unreadCount": 0, "timestamp": "..." }
```
