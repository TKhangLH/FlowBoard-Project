# PBI-030 — API khu vực “Chưa lên lịch” của Calendar

Tái sử dụng API danh sách thẻ và API hạn chót hiện có. Không cần endpoint, migration hay dependency từ PBI-027/PBI-029. PBI-030 không triển khai archive và không thay đổi quy tắc hiện tại của API.

## Query sidebar

```http
GET /api/boards/:boardId/cards?dueDateFilter=no_due_date&limit=50&offset=0
Authorization: Bearer <access-token>
```

FE phải dùng `dueDateFilter=no_due_date` của BE, không tải toàn board rồi lọc ở client. Chỉ thẻ thuộc board được yêu cầu có `due_date IS NULL` được trả về. SQL áp dụng điều kiện trước `LIMIT/OFFSET`.

Sidebar bỏ cả `start` và `end`; hai tham số này dành cho query lịch. Nếu vẫn kết hợp `no_due_date` với cặp `start/end` hợp lệ, API giữ ngữ nghĩa AND và trả rỗng vì thẻ null không nằm trong khoảng ngày. Cặp mốc thiếu hoặc sai vẫn trả 400.

Có thể kết hợp `listId`, `assigneeId` (UUID hoặc `unassigned`), `labelId` (UUID hoặc `unlabeled`), `sortBy`, `sortDirection`, `groupBy` như [API danh sách thẻ](./pbi-020-card-list-api.md). Các bộ lọc kết hợp theo AND.

## Response và phân trang

```json
{
  "data": {
    "cards": [
      {
        "id": "10000000-0000-4000-8000-000000000001",
        "listId": "20000000-0000-4000-8000-000000000001",
        "listTitle": "Inbox",
        "title": "Thẻ tổng hợp chưa lên lịch",
        "position": "a0",
        "dueDate": null,
        "assignees": [],
        "labels": []
      }
    ],
    "nextOffset": null
  }
}
```

DTO danh sách không thay đổi. `assignees` chứa `{ userId, fullName }`, `labels` chứa `{ id, name, color }`. Mặc định sắp xếp theo thứ tự Kanban: vị trí list, ID list, vị trí card theo collation `C`, ID card. `sortBy=title|dueDate`, `sortDirection=asc|desc`, `groupBy=list` giữ hành vi cũ; `sortDirection` phải có `sortBy`.

- `limit`: 1–100, mặc định 50; `offset`: 0–2147483647, mặc định 0.
- Dùng chính `data.nextOffset` làm offset trang tiếp theo, giữ nguyên board, bộ lọc, thứ tự và limit. Dừng khi `nextOffset=null`.
- Board trống, toàn thẻ đã có hạn chót hoặc offset vượt kết quả: `{ "data": { "cards": [], "nextOffset": null } }`.
- Phân trang theo offset không phải snapshot. Khi đổi board/bộ lọc/thứ tự hoặc sau PATCH, reset offset về 0 và tải lại; loại response cũ và tránh trùng card bằng ID.

## Quyền và PATCH hạn chót

Admin, Member, Observer có quyền đọc theo membership hiện có của board. Chỉ Admin/Member được PATCH. Thiếu membership không được đọc hay cập nhật.

```http
PATCH /api/cards/:id/due-date
Authorization: Bearer <access-token>
Content-Type: application/json

{ "dueDate": "2026-11-18T02:00:00.000Z" }
```

Đặt hạn chót thành công trả 200 `{ data: CardDto }`: `id`, `listId`, `title`, `position`, `dueDate` (ISO UTC hoặc null), `isOverdue`, `createdAt`, `updatedAt`. DTO PATCH khác DTO danh sách; khi đồng bộ Card, giữ các trường metadata danh sách đã có như nhãn và assignee.

Thẻ vừa đặt hạn chót biến mất khỏi sidebar và xuất hiện trong query lịch nếu `start <= dueDate < end`. Để xóa hạn chót, gửi cùng endpoint với `{ "dueDate": null }`; thẻ xuất hiện lại trong sidebar và ra khỏi query lịch theo khoảng.

FE tính thời điểm từ ngày thả và múi giờ trình duyệt, quyết định giờ hạn chót theo quy tắc UI rồi gửi `date.toISOString()` (ISO UTC). Ví dụ 09:00 ngày 18/11/2026 ở UTC+07:00 là `2026-11-18T02:00:00.000Z`. Không lấy ngày UTC trực tiếp làm ngày người dùng thả. Dùng `URLSearchParams` khi gửi khoảng lịch có offset `+07:00`.

Sau PATCH thành công, FE đồng bộ dữ liệu Card dùng chung cho các view và tải lại cả sidebar lẫn khoảng lịch hiện tại. Nếu optimistic update thất bại, rollback Card/event/sidebar về trạng thái trước thao tác, hiển thị lỗi và cho phép thử lại. Observer chỉ đọc; ẩn hoặc vô hiệu hóa thao tác đặt/xóa hạn chót, đồng thời vẫn xử lý 403 từ BE nếu quyền thay đổi.

## Xử lý lỗi

Lỗi dùng envelope `{ error: { code, message, details? } }`; không dùng kết quả lỗi để thay thế danh sách thành công.

| HTTP | Trường hợp / xử lý FE |
| --- | --- |
| 400 | Query sai (filter không hỗ trợ, UUID sai, limit/offset ngoài miền, khoảng ngày sai), body PATCH thiếu/sai hoặc trường thừa. Mã thường là `VALIDATION_ERROR`; sửa request, không tự lặp vô hạn. |
| 401 | `UNAUTHENTICATED`: thiếu hoặc hết phiên; dùng luồng refresh/đăng nhập hiện có. |
| 403 | `FORBIDDEN`: không có quyền đọc board hoặc Observer thử PATCH; rollback nếu đã cập nhật UI. |
| 404 | PATCH thẻ không tồn tại (`CARD_NOT_FOUND`), hoặc tài nguyên liên quan đã bị xóa; tải lại dữ liệu. GET board không có membership trả 403 theo hành vi hiện tại. |
| 500 / 503 | Lỗi nội bộ hoặc dịch vụ tạm không khả dụng; giữ dữ liệu đã tải, rollback optimistic update và cho phép thử lại. |

Tham khảo [tích hợp Calendar](./README-PBI-028-calendar-fe.md) để tải query lịch có cặp `start/end` và [contract danh sách](./pbi-020-card-list-api.md) cho đầy đủ bộ lọc.

## Kiểm chứng và cách chạy

Chạy từ thư mục `apps/api`:

```powershell
pnpm test:pbi030:local "C:/Program Files/PostgreSQL/18/bin"
```

Hoặc dùng Node với công cụ đã cài nếu PowerShell/pnpm bị hạn chế:

```powershell
node node_modules/typescript/bin/tsc -p tsconfig.scripts.json
node .cache/script-tools/scripts/test-pbi030-local.js "C:/Program Files/PostgreSQL/18/bin"
```

Launcher riêng [test-pbi030-local.ts](../apps/api/scripts/test-pbi030-local.ts) không đọc cấu hình database bên ngoài hay file môi trường. Nó tạo cluster tạm với dữ liệu tổng hợp, chỉ nghe `127.0.0.1` trên cổng được cấp riêng; kiểm tra data directory, cluster name, địa chỉ/cổng server, user và marker database trước test. Cluster được dừng trong `finally`; thư mục tạm chỉ bị xóa sau khi xác minh phạm vi và không còn PID file. Không dùng migration lên database thật.

Bộ [test PostgreSQL PBI-030](../apps/api/tests/pbi030-unscheduled.postgres.test.ts) gọi route bằng `app.inject`, dùng SQL reader, authorization và PATCH repository thật. Nó yêu cầu launcher và marker; không skip, không dùng SQL mock, không fallback sang database ngoài. Lệnh test API thông thường loại bộ này để chạy riêng qua launcher. [Test guard](../apps/api/tests/pbi030-disposable-guard.test.ts) chỉ kiểm tra validation cấu hình tổng hợp, không phải bằng chứng PostgreSQL pass.

Bao phủ board trống/toàn null/toàn có hạn chót, cách ly board, 123 thẻ null qua ba trang xen kẽ thẻ đã lên lịch, thứ tự/tie-breaker/nextOffset, bộ lọc kết hợp, xác thực/quyền/query sai, đặt/xóa hạn chót, Observer PATCH không đổi dữ liệu và các query mặc định/bộ lọc cũ. Test Calendar kiểm tra mốc `start` được bao gồm, `end` bị loại và AND với `no_due_date` trả rỗng.

Kết quả chạy ngày 13/11/2026 trên Windows:

- PostgreSQL 18.7 thực tế qua launcher riêng: **36 pass, 0 fail, 0 skip**. Cluster identity và cleanup đều thành công. Các lần thử launcher trước đó thất bại ở bước khởi động/identity đã được sửa; không tính các lần đó là PostgreSQL pass.
- Bộ test API thông thường: **652 pass, 1 fail, 4 skip**. Trong đó các bộ card list/route/due-date dùng fixture/SQL mock có **65 pass**; guard PBI-030 có **12 pass**. Không coi mock hay skip là bằng chứng PostgreSQL.
- Fail ngoài phạm vi: [activity.routes.integration.test.ts](../apps/api/tests/activity.routes.integration.test.ts), Scenario 6 tại dòng 351, kỳ vọng `CARD_DUE_DATE_UPDATED` ở đầu timeline nhưng nhận `CARD_MOVED`. Giữ nguyên production code và test này. Bốn ca PostgreSQL cũ (activity, assignees, checklists, comments) skip trong lệnh API thường và chưa được kiểm chứng lại bằng database thật trong task này.
- Typecheck API và biên dịch launcher pass; lint API 0 lỗi, 4 warning có sẵn. Kiểm tra thêm FE: typecheck fail vì thiếu `@fullcalendar/*` và lỗi kiểu kéo theo, lint 0 lỗi/1 warning cũ. Không cài dependency hoặc sửa FE ngoài phạm vi.

Chưa kiểm chứng thao tác kéo thả/rollback trên trình duyệt, E2E FE hay các database integration ngoài PBI-030. Không chạy migration/database thật; không commit, push hoặc tạo PR.
