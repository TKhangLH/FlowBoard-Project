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
| `groupBy` | `list` để xếp theo list; `dueDate` để gom theo hạn chót (PBI-027), bắt buộc truyền `timeZone`. Response vẫn là danh sách phẳng. |
| `timeZone` | Tên múi giờ IANA của trình duyệt, ví dụ `Asia/Ho_Chi_Minh`, `America/New_York`, `UTC`. Bắt buộc khi `groupBy=dueDate`; nếu truyền trong chế độ khác vẫn phải hợp lệ nhưng không ảnh hưởng kết quả. |
| `start` | Mốc bắt đầu khoảng hạn chót của PBI-028, dạng ISO 8601 có múi giờ (`Z` hoặc offset như `+07:00`). Phải truyền cùng `end`. |
| `end` | Mốc kết thúc khoảng hạn chót, cùng định dạng với `start`. Phải truyền cùng `start` và thỏa `start < end` theo thời điểm thực. |
| `limit` | Số nguyên từ 1 đến 100, mặc định 50. |
| `offset` | Số nguyên không âm, mặc định 0. |

Kết hợp bộ lọc theo điều kiện AND. Khi tải trang tiếp theo, giữ nguyên bộ lọc và thứ tự, rồi truyền `data.nextOffset` vào `offset`. Một nhóm list có thể trải qua nhiều trang.

Response 200 có dạng `{ data: { cards, nextOffset } }`. Mỗi thẻ có `id`, `title`, `listId`, `listTitle`, `position`, `dueDate` (ISO 8601 hoặc `null`), `assignees` (mảng `{ userId, fullName }`) và `labels` (mảng `{ id, name, color }`).

Chỉ `groupBy=dueDate` bổ sung `dueDateGroup` trên từng thẻ. Xem [contract và hướng dẫn tích hợp FE PBI-027](./pbi-027-due-date-grouping-api.md) để biết quy tắc ngày/tuần, Done, phân trang và kéo thẻ vào Today.

Board trống hoặc bộ lọc không có kết quả trả `cards: []` và `nextOffset: null`. `nextOffset: null` cũng đánh dấu trang cuối. Tham số sai trả 400, thiếu xác thực trả 401 và thiếu quyền đọc board trả 403.

## Lọc khoảng hạn chót cho Calendar View — PBI-028

`start` và `end` phải được truyền cùng nhau. API từ chối với 400 khi thiếu một mốc, sai định dạng, thiếu múi giờ hoặc `start >= end`. Hai mốc được so sánh theo thời điểm thực, không theo thứ tự chuỗi; hai chuỗi có offset khác nhau nhưng cùng biểu diễn một thời điểm cũng bị từ chối.

Khi có cả hai mốc, API lọc theo `start <= dueDate < end`. Thẻ có hạn chót đúng `start` thuộc kết quả, đúng `end` không thuộc kết quả. Thẻ chưa có hạn chót (`dueDate=null`) nằm ngoài kết quả theo khoảng. Điều kiện này kết hợp AND với phạm vi board và các bộ lọc hiện có, được áp dụng trong SQL trước `LIMIT/OFFSET`.

Khi bỏ cả hai mốc, API giữ hành vi Table/List hiện tại: không lọc theo khoảng hạn chót và không tự loại thẻ có `dueDate=null`. Nếu sắp xếp theo `dueDate`, các thẻ chưa có hạn chót vẫn ở cuối. Quy tắc `sortDirection` phải đi cùng `sortBy` không thay đổi.

Ví dụ gọi API theo giờ Việt Nam, cách encode query, phân trang Calendar và checklist kiểm chứng được tập trung trong (./README-PBI-028-calendar-fe.md).
