# API danh sách thẻ PBI-020

`GET /api/boards/:boardId/cards` dùng Bearer token. Các vai trò Admin, Member và Observer của board có quyền đọc.

| Tham số | Giá trị |
| --- | --- |
| `listId` | UUID của list cần lọc. |
| `assigneeId` | UUID người phụ trách hoặc `unassigned` để lọc thẻ chưa được giao. |
| `labelId` | UUID của nhãn cần lọc hoặc `unlabeled` để lọc thẻ chưa gắn nhãn nào. |
| `dueDateFilter` | `overdue` (quá hạn, trừ cột Done/Hoàn thành), `upcoming` (sắp tới hạn), `no_due_date` (chưa đặt hạn chót) hoặc `has_due_date` (đã có hạn chót). |
| `sortBy` | `title` hoặc `dueDate`. Khi bỏ qua, API trả thứ tự Kanban. |
| `sortDirection` | `asc` mặc định hoặc `desc`. Chỉ dùng cùng `sortBy`. Hạn chót trống luôn ở cuối thứ tự sắp xếp. |
| `groupBy` | `list` để xếp các thẻ cùng list liền nhau theo thứ tự list. Response vẫn là danh sách phẳng. |
| `limit` | Số nguyên từ 1 đến 100, mặc định 50. |
| `offset` | Số nguyên không âm, mặc định 0. |

Kết hợp bộ lọc theo điều kiện AND. Khi tải trang tiếp theo, giữ nguyên bộ lọc và thứ tự, rồi truyền `data.nextOffset` vào `offset`. Một nhóm list có thể trải qua nhiều trang.

Response 200 có dạng `{ data: { cards, nextOffset } }`. Mỗi thẻ có `id`, `title`, `listId`, `listTitle`, `position`, `dueDate` (ISO 8601 hoặc `null`), `assignees` (mảng `{ userId, fullName }`) và `labels` (mảng `{ id, name, color }`).

Board trống hoặc bộ lọc không có kết quả trả `cards: []` và `nextOffset: null`. `nextOffset: null` cũng đánh dấu trang cuối. Tham số sai trả 400, thiếu xác thực trả 401 và thiếu quyền đọc board trả 403.
