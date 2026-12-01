# PBI-031: WebSocket đồng bộ Realtime — Tài liệu API Contract cho FE

Tài liệu bàn giao WebSocket Gateway Backend cho phần Client + Zustand store sync (FE - Thuật).

---

## 1. Đường dẫn kết nối WebSocket

Lấy từ biến `VITE_API_URL` (đổi `https://` → `wss://`, `http://` → `ws://`):

### Kết nối trực tiếp vào một phòng bảng
```text
wss://<API_HOST>/ws/boards/<boardId>?token=<accessToken>&clientId=<tabClientId>
```

### Kết nối dùng chung của giao diện
```text
wss://<API_HOST>/ws?token=<accessToken>&clientId=<tabClientId>
```
Sau khi kết nối, gửi JSON để vào / rời phòng:
```json
{ "type": "join_board", "boardId": "<boardId>" }
{ "type": "leave_board", "boardId": "<boardId>" }
```

> **Lưu ý chống cập nhật 2 lần (AC ii) nhưng vẫn đồng bộ 2 tab của cùng 1 user (Scenario 8):**
> - Mỗi tab trình duyệt sinh 1 `clientId` ngẫu nhiên (ví dụ `crypto.randomUUID()`).
> - Gửi `clientId` qua query `?clientId=<id>` khi mở WebSocket **và** gắn header `X-Client-Id: <id>` khi gọi các REST API ghi (`POST`/`PATCH`/`DELETE`).
> - Backend sẽ **không gửi ngược event về đúng tab gửi request**, nhưng **vẫn gửi sang tab/trình duyệt thứ 2 của cùng người dùng**.

---

## 2. Xác thực, Origin & Mã lỗi kết nối

- **Origin check:** Backend đối chiếu header `Origin` với `AUTH_ALLOWED_ORIGINS` (Vercel Staging/Prod, `http://localhost:5173`). Sai Origin → từ chối ngay **`HTTP 403`** trước khi nâng cấp socket.
- **Token check:** Xác thực JWT access token (cùng `auth_version`). Thiếu/sai/hết hạn → từ chối ngay **`HTTP 401`**.
- **Quyền vào Board:** Chỉ thành viên Board (`board.read`) mới vào được phòng. Không phải thành viên → **`HTTP 403`** (với `/ws/boards/:boardId`) hoặc message `{ "type": "error", "code": "FORBIDDEN", "boardId": "..." }` (với `/ws`).
- **Close codes quan trọng cho cơ chế Reconnect Backoff ở FE:**
  - `1001`: Server đang khởi động lại / ngủ (Render free tier) → **nên reconnect với exponential backoff**, khi nối lại thì refetch dữ liệu Board để không bỏ sót sự kiện.
  - `4401`: Access token đã hết hạn trong khi đang giữ kết nối → **gọi `/api/auth/refresh` lấy token mới rồi reconnect**.
  - `4403`: User bị xóa khỏi Board (`member:removed`) → **không reconnect vào Board này nữa**, điều hướng ra khỏi Board hoặc báo mất quyền.

---

## 3. Ping / Pong giữ kết nối (Heartbeat)

- Server tự gửi WebSocket protocol `ping` định kỳ mỗi **25 giây** (trình duyệt tự động trả `pong`, không cần code thêm).
- Nếu FE muốn chủ động đo trạng thái kết nối ở tầng ứng dụng, có thể gửi:
  ```json
  { "type": "ping" }
  ```
  Server trả lại:
  ```json
  { "type": "pong", "timestamp": "2026-11-23T15:00:00.000Z" }
  ```

---

## 4. Các tin nhắn hệ thống từ Server

| `type` | Dữ liệu | Ý nghĩa |
| --- | --- | --- |
| `connected` | `{ type, userId, clientId?, boardId?, timestamp }` | Kết nối thành công |
| `joined_board` | `{ type, boardId }` | Đã vào room của Board |
| `left_board` | `{ type, boardId }` | Đã rời room của Board |
| `pong` | `{ type, timestamp }` | Phản hồi `{ type: "ping" }` |
| `error` | `{ type, code, boardId?, message }` | Lỗi thao tác WS (`FORBIDDEN`, `INVALID_JSON`, `INVALID_MESSAGE`) |

---

## 5. Định dạng Sự kiện Đồng bộ Board (Broadcast trong Room)

Mọi sự kiện nghiệp vụ đều có chung cấu trúc:
```json
{
  "eventId": "uuid",
  "type": "<event_type>",
  "boardId": "<boardId>",
  "actorUserId": "<userId>",
  "clientId": "<originatingTabClientId>",
  "timestamp": "2026-11-23T15:00:00.000Z",
  "payload": {}
}
```

### Danh sách `type` và `payload`

| Nhóm | `type` | `payload` |
| --- | --- | --- |
| **Card** | `card:created` | `{ card: CardDto }` |
| **Card** | `card:updated` | `{ card: CardDto }` |
| **Card** | `card:moved` | `{ card: CardDto, fromListId?, toListId }` *(chứa `position` Fractional Indexing để giữ đúng thứ tự)* |
| **Card** | `card:due_date_updated` | `{ card: CardDto }` |
| **Card** | `card:archived` / `card:restored` | `{ card: CardDto }` |
| **Card** | `card:deleted` | `{ cardId }` |
| **List** | `list:created` / `list:updated` | `{ list: ListDto }` |
| **List** | `list:archived` / `list:restored` | `{ list: ListDto }` |
| **List** | `list:deleted` | `{ listId, boardId }` |
| **Comment** | `comment:created` / `comment:updated` | `{ cardId, comment: CardCommentDto }` |
| **Comment** | `comment:deleted` | `{ commentId, cardId }` |
| **Member** | `member:role_updated` | `{ userId, role }` |
| **Member** | `member:removed` | `{ userId, reason? }` *(socket của user bị xóa sẽ bị đẩy khỏi room / đóng code `4403`)* |
| **Member** | `member:avatar_changed` | `{ userId }` để các tab cùng bảng đọc lại ảnh người phụ trách |
| **Board** | `board:details_changed` | `{ resource, cardId? }` cho nhãn, phân công, checklist, tệp và bìa |
| **Board** | `board:archived`, `board:restored`, `board:deleted` | Sự kiện vòng đời bảng |

## Sự kiện theo tài khoản và danh mục

- `notification:new`, `notification:read`, `notification:read_all`, `notification:deleted` và `notification:changed` chỉ gửi tới người nhận thông báo.
- `view:changed` yêu cầu tải lại cấu hình cá nhân của bảng trên các phiên cùng tài khoản.
- `catalog:changed` báo các kết nối đã xác thực tải lại danh mục Workspace, bảng hoặc thành viên đang mở. Tín hiệu này chỉ mang loại sự kiện, còn API đọc áp dụng quyền của từng người.

Gateway giữ kết nối và phòng trong từng tiến trình. Bản chạy API dùng PostgreSQL `LISTEN/NOTIFY` để chuyển tiếp giữa các tiến trình. Khi trình lắng nghe kết nối lại, mã đóng `1012` yêu cầu trình duyệt kết nối lại và đọc trạng thái mới. Các sự kiện WebSocket không được lưu để phát lại. Xem [cấu hình kết nối PostgreSQL](environments.md).
