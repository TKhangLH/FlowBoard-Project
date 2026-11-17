# PBI-028 — Hướng dẫn tích hợp Calendar View

Tài liệu bàn giao BE cho FE Calendar View. Đối chiếu với commit `b7775ab` trên nhánh `feature/PBI-028-Calendar-View-be`. Khi ghép FE, kiểm tra backend đang chạy đã chứa commit này hoặc bản merge tương ứng.

## 1. Contract API dùng chung

Calendar gọi `GET /api/boards/:boardId/cards` với cặp `start/end`. Quy tắc validation, quyền đọc, tham số, trường response và mã lỗi được mô tả tại [tài liệu API danh sách thẻ dùng chung](./pbi-020-card-list-api.md). Các bước dưới đây hướng dẫn FE ghép API này vào Calendar.

## 2. Tạo URL và tải đủ các trang

Dùng khoảng thực tế đang hiển thị trên lịch, kể cả những ngày đầu hoặc cuối thuộc tháng liền kề. Ví dụ dưới đây minh họa riêng tháng 11/2026 theo giờ Việt Nam.

```ts
const params = new URLSearchParams({
  start: '2026-11-01T00:00:00+07:00',
  end: '2026-12-01T00:00:00+07:00',
  limit: '50',
  offset: '0',
});

const url = `/api/boards/${encodeURIComponent(boardId)}/cards?${params}`;
```

Đưa giá trị ISO gốc vào `URLSearchParams` để dấu `+` được encode thành `%2B`. Hai mốc trong ví dụ tương đương `2026-10-31T17:00:00Z` và `2026-11-30T17:00:00Z`.

Sau mỗi trang, cộng các thẻ vào kết quả của khoảng đang tải. Nếu `data.nextOffset` khác `null`, đặt `offset` bằng đúng giá trị đó và tải tiếp với cùng khoảng, limit, bộ lọc và thứ tự. Dừng ở `nextOffset=null`. Board trống hoặc khoảng không có thẻ trả `cards: []` và `nextOffset: null`.

Khi đổi board, khoảng lịch hoặc bộ lọc, reset `offset=0` và bắt đầu bộ kết quả mới. Loại response cũ nếu người dùng đã chuyển sang khoảng khác, board khác hoặc phiên đăng nhập khác.

Trong FE, tham khảo adapter Table tại [tableApi.ts](../apps/web/src/features/boards/table/tableApi.ts) để dùng chung `apiRequest`, xử lý phiên, refresh token và kiểm tra response bằng Zod. Hàm `getTableCards` hiện nhận `boardId` và `offset`, cần bổ sung cách truyền khoảng cho luồng Calendar.

## 3. Hiển thị ngày và đổi hạn chót

Dùng `card.id` làm ID event, `card.title` làm tiêu đề và `card.dueDate` làm thời điểm đặt event. Cấu hình múi giờ hiển thị nhất quán với cách tạo `start/end`. Với ví dụ UTC+07:00, hạn chót `2026-10-31T17:30:00Z` phải hiện ở ngày 01/11/2026 lúc 00:30.

Nếu FE triển khai kéo thả, dùng API hạn chót đã có.

```http
PATCH /api/cards/:id/due-date
Content-Type: application/json

{ "dueDate": "2026-11-18T02:00:00.000Z" }
```

Body `{ "dueDate": null }` dùng để xóa hạn chót. API trả `{ data: CardDto }`. Admin và Member được cập nhật, Observer chỉ đọc. Tái sử dụng adapter [dueDateApi.ts](../apps/web/src/features/boards/due-date/dueDateApi.ts) qua `dueDateApi.update(cardId, dueDate)` để chuẩn hóa ISO UTC, xử lý phiên và kiểm tra response.

Sau khi lưu thành công, đồng bộ hạn chót với dữ liệu Card dùng chung cho các view và tải lại khoảng khi cần. Nếu UI di chuyển event trước khi có response, hoàn tác khi lưu thất bại. Hai bên cần chốt cách giữ hoặc thay đổi giờ hạn chót khi kéo sang ngày khác.

## 4. Thẻ chưa lên lịch

Query theo khoảng chỉ trả thẻ có hạn chót trong khoảng đó. Khu vực “Chưa lên lịch” dùng bộ lọc BE đã có: `GET /api/boards/:boardId/cards?dueDateFilter=no_due_date&limit=50&offset=0`. Không truyền `start/end` cho sidebar; nếu kết hợp cặp mốc hợp lệ, API vẫn AND các điều kiện và trả rỗng.

FE phải dùng bộ lọc BE thay vì tải toàn board rồi lọc `dueDate=null` ở client. Tải tiếp bằng `data.nextOffset` tới khi `null`. Sau PATCH đặt/xóa hạn chót thành công, đồng bộ dữ liệu Card dùng chung và tải lại sidebar cùng khoảng lịch; rollback optimistic update khi thất bại. FE tính thời điểm theo ngày thả và múi giờ trình duyệt rồi gửi ISO UTC. Xem [contract và hướng dẫn PBI-030](./pbi-030-unscheduled-api.md) cho response, phân trang, quyền và xử lý lỗi.

## 5. Checklist ghép FE và BE

Dùng dữ liệu tổng hợp trên PostgreSQL test cô lập để kiểm tra các ca sau.

| Ca thử | Kết quả mong đợi |
| --- | --- |
| Thẻ đúng `start` | Có trong kết quả. |
| Thẻ đúng `end` | Thuộc khoảng tiếp theo. |
| Thẻ ngoài khoảng hoặc `dueDate=null` | Nằm ngoài kết quả theo khoảng. |
| Hai chuỗi mốc có offset khác nhau nhưng cùng thời điểm | Trả 400. |
| Hạn chót sát nửa đêm UTC và giờ Việt Nam | Event nằm đúng ngày theo múi giờ đã chốt. |
| Khoảng có hơn 50 thẻ | Hiển thị đủ sau khi tải hết các trang. |
| Đổi tháng nhanh khi request cũ đang chạy | Hiển thị kết quả của khoảng mới nhất. |
| Board hoặc khoảng trống | Lịch trống, kết thúc phân trang. |
| Observer xem lịch và thử đổi hạn chót | Đọc thành công, cập nhật bị từ chối. |
| Kéo thả lưu thành công hoặc thất bại | Đồng bộ Card sau thành công, hoàn tác UI khi thất bại. |

## 6. Trạng thái kiểm chứng khi bàn giao

Theo kết quả chạy đã báo trong quá trình làm task, bộ test API có 620 pass, 4 skip, lint có 0 lỗi và 4 warning ở mã cũ. Typecheck đã pass trước bước sửa tài liệu. pnpm gặp `Access is denied` khi tạo tiến trình con, các kiểm tra được chạy bằng công cụ đã cài qua lệnh thay thế.

Test PBI-028 dùng route thật qua `app.inject`, fixture và SQL mock để kiểm tra validation, parameters, vị trí điều kiện trước phân trang và `nextOffset`. Phần lọc thực tế trên PostgreSQL đối với mốc `start`, mốc `end`, `dueDate=null` và phân trang kết quả đã lọc còn cần kiểm chứng. Checklist ở trên là phần cần thử khi tích hợp.
