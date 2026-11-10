# API danh sách thẻ PBI-020

`GET /api/boards/:boardId/cards` dùng Bearer token. Các vai trò Admin, Member và Observer của board có quyền đọc.

| Tham số | Giá trị |
| --- | --- |
| `listId` | UUID của list cần lọc. |
| `assigneeId` | UUID người phụ trách hoặc `unassigned` để lọc thẻ chưa được giao. |
| `sortBy` | `title` hoặc `dueDate`. Khi bỏ qua, API trả thứ tự Kanban. |
| `sortDirection` | `asc` mặc định hoặc `desc`. Chỉ dùng cùng `sortBy`. Hạn chót trống luôn ở cuối thứ tự sắp xếp. |
| `groupBy` | `list` để xếp các thẻ cùng list liền nhau theo thứ tự list. Response vẫn là danh sách phẳng. |
| `start` | Mốc bắt đầu khoảng hạn chót của PBI-028, dạng ISO 8601 có múi giờ (`Z` hoặc offset như `+07:00`). Phải truyền cùng `end`. |
| `end` | Mốc kết thúc khoảng hạn chót, cùng định dạng với `start`. Phải truyền cùng `start` và thỏa `start < end` theo thời điểm thực. |
| `limit` | Số nguyên từ 1 đến 100, mặc định 50. |
| `offset` | Số nguyên không âm, mặc định 0. |

Kết hợp bộ lọc theo điều kiện AND. Khi tải trang tiếp theo, giữ nguyên bộ lọc và thứ tự, rồi truyền `data.nextOffset` vào `offset`. Một nhóm list có thể trải qua nhiều trang.

Response 200 có dạng `{ data: { cards, nextOffset } }`. Mỗi thẻ có `id`, `title`, `listId`, `listTitle`, `position`, `dueDate` (ISO 8601 hoặc `null`), `assignees` (mảng `{ userId, fullName }`) và `labels` (mảng `{ id, name, color }`).

Board trống hoặc bộ lọc không có kết quả trả `cards: []` và `nextOffset: null`. `nextOffset: null` cũng đánh dấu trang cuối. Tham số sai trả 400, thiếu xác thực trả 401 và thiếu quyền đọc board trả 403.

## PBI-028: Lọc khoảng hạn chót cho Calendar View

`start` và `end` phải được truyền cùng nhau. API từ chối với 400 khi thiếu một mốc, sai định dạng, thiếu múi giờ hoặc `start >= end`. Hai mốc được so sánh theo thời điểm thực, không theo thứ tự chuỗi; hai chuỗi có offset khác nhau nhưng cùng biểu diễn một thời điểm cũng bị từ chối.

Khi có cả hai mốc, API lọc theo khoảng nửa mở:

```text
start <= dueDate < end
```

Thẻ có hạn chót đúng `start` thuộc kết quả; đúng `end` không thuộc kết quả. Thẻ chưa có hạn chót (`dueDate=null`) nằm ngoài kết quả theo khoảng. Điều kiện này kết hợp AND với phạm vi board và các bộ lọc hiện có, được áp dụng trong SQL trước `LIMIT/OFFSET`.

Khi bỏ cả hai mốc, API giữ hành vi Table/List hiện tại: không lọc theo khoảng hạn chót và không tự loại thẻ có `dueDate=null`. Nếu sắp xếp theo `dueDate`, các thẻ chưa có hạn chót vẫn ở cuối. Quy tắc `sortDirection` phải đi cùng `sortBy` không thay đổi.

### Ví dụ tháng 11/2026 theo giờ Việt Nam

Dùng khoảng từ 00:00 ngày 01/11/2026 đến trước 00:00 ngày 01/12/2026 theo UTC+07:00:

```text
start = 2026-11-01T00:00:00+07:00
end   = 2026-12-01T00:00:00+07:00
```

Hai mốc tương đương theo UTC là `2026-10-31T17:00:00Z` và `2026-11-30T17:00:00Z`.

Trong query string, dấu `+` của offset phải được encode thành `%2B`; dấu `+` để nguyên có thể bị giải mã thành khoảng trắng và làm tham số không hợp lệ. Ví dụ:

```http
GET /api/boards/:boardId/cards?start=2026-11-01T00:00:00%2B07:00&end=2026-12-01T00:00:00%2B07:00&limit=50&offset=0
```

FE nên dùng `URLSearchParams` với giá trị ISO gốc để tự encode đúng, không encode trước rồi đưa vào `URLSearchParams` lần nữa:

```ts
const params = new URLSearchParams({
  start: '2026-11-01T00:00:00+07:00',
  end: '2026-12-01T00:00:00+07:00',
  limit: '50',
  offset: '0',
});

// Sau khi nhận response { data: { cards, nextOffset } }:
if (data.nextOffset !== null) {
  params.set('offset', String(data.nextOffset));
  // Tải trang tiếp theo với cùng start/end, limit, các bộ lọc và thứ tự.
}
```

Giữ nguyên `start/end` trong toàn bộ quá trình tải các trang của một khoảng; chỉ thay `offset` bằng `data.nextOffset`. Dừng khi `nextOffset=null`. Khi đổi khoảng hiển thị trên Calendar, bắt đầu lại với cặp mốc mới và `offset=0`.

### Phạm vi kiểm chứng

Test route PBI-028 dùng `app.inject` với dữ liệu giả để kiểm tra validation, chuyển nguyên `start/end` xuống reader và giữ response `{ data: { cards, nextOffset } }`. SQL mock kiểm tra toán tử `>=`/`<`, giá trị truyền qua parameters, các bộ lọc kết hợp và vị trí điều kiện trước phân trang. Test `nextOffset` dùng các hàng mock trả sẵn.

Các test mock không thực thi SQL trên PostgreSQL. Hành vi lọc thực tế đối với thẻ đúng mốc `start`, đúng mốc `end`, `dueDate=null` và phân trang trên kết quả đã lọc của PostgreSQL chưa được xác minh.
