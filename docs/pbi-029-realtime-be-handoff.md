# PBI-029: BE Realtime cho hạn chót Calendar

## Contract

`GET /api/boards/:boardId/events`

- Header: `Authorization: Bearer <accessToken>`; không truyền token trong URL.
- `boardId` phải là UUID. Không nhận query parameter.
- Dùng xác thực access token hiện có và quyền `board.read` từ membership BE: Admin, Member, Observer được xem; người ngoài bị 403. Observer vẫn không được PATCH thẻ.
- Trước khi mở stream: lỗi trả JSON theo contract `{ "error": { "code": "...", "message": "..." } }`, gồm 400/401/403; lỗi dịch vụ trả theo handler hiện có.
- Thành công: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-store, no-cache, no-transform`, `X-Accel-Buffering: no`. CORS giữ cấu hình origin/header hiện có.
- Mở đầu: comment `: connected` và `retry: 3000`. Heartbeat là comment `: heartbeat` mỗi 15 giây sau kiểm tra quyền, không phải sự kiện cập nhật.
- Phiên/user/membership được kiểm tra lại trước mỗi sự kiện và mỗi heartbeat. Mất quyền hoặc kiểm tra thất bại sẽ đóng stream; lúc đang nhàn rỗi phát hiện mất quyền ở heartbeat kế tiếp (tối đa khoảng 15 giây nếu truy vấn phản hồi bình thường). Có timer riêng đóng khi access token hết hạn.
- Sau khi mở SSE, lỗi kết thúc kết nối; không chèn JSON lỗi vào stream. Client phải xác thực lại khi reconnect bị 401/403.

Ví dụ frame (toàn bộ ID và thời gian dưới đây là fixture tổng hợp):

```text
id: 9f2db7cc-823e-49b1-b534-e67f62b12b31
event: card.dueDate.updated
data: {"eventId":"9f2db7cc-823e-49b1-b534-e67f62b12b31","boardId":"22931d48-773a-4f9d-a989-4a81b955fadb","cardId":"172dd4d7-717f-42c6-a069-d3a4a165504c","dueDate":"2026-12-04T08:30:00.000Z","updatedAt":"2026-11-12T12:00:00.000Z"}

```

Xóa hạn chót dùng cùng event, với `dueDate: null`. `updatedAt` lấy từ bản ghi đã lưu; thời gian được serialize ISO UTC. `eventId` là UUID mới cho mỗi lần phát, đồng thời là trường `id` của SSE.

Event chỉ phát sau khi `repository.transaction` resolve sau COMMIT. Validation, phân quyền, DB hoặc COMMIT thất bại không phát. Lỗi listener/publisher không đổi PATCH thành lỗi khi dữ liệu đã lưu. Response PATCH và hành vi Activity Log hiện có được giữ nguyên.

## Bàn giao FE

1. Đọc stream bằng `fetch` với Bearer header và `AbortController`. `EventSource` gốc không hỗ trợ Bearer header. Ví dụ khởi tạo:

   ```ts
   const controller = new AbortController();
   const response = await fetch(`${apiBase}/api/boards/${boardId}/events`, {
     headers: { Authorization: `Bearer ${accessToken}`, Accept: 'text/event-stream' },
     signal: controller.signal,
   });
   // Kiểm tra status/content-type, sau đó đọc response.body với parser SSE.
   // Khi đổi board/đăng xuất/unmount: controller.abort(), hủy timer reconnect.
   ```

2. Parser cần ghép chunk UTF-8 và frame kết thúc bởi dòng trống; một chunk không nhất thiết là một event. Bỏ qua comment heartbeat, xử lý `event`, `id`, `data`, `retry` theo SSE.
3. Khi nhận `card.dueDate.updated`, tải lại **khoảng Calendar đang hiển thị và danh sách chưa lên lịch**. Có thể gộp các lần refetch gần nhau; hủy/bỏ kết quả cũ khi board hoặc khoảng ngày đã đổi.
4. Mỗi lần mở/reconnect thành công cũng refetch cả hai nguồn để bù sự kiện lỡ trong lúc mất mạng. Hub không lưu lịch sử, không replay theo `Last-Event-ID`, không bảo đảm exactly-once/thứ tự giữa các request đồng thời. Dùng dữ liệu refetch làm nguồn chính.
5. Reconnect với backoff/jitter, tránh vòng lặp dày. Khi access token hết hạn, dùng cơ chế refresh hiện có rồi mở stream mới. 403 thì dừng stream và cập nhật giao diện quyền; đăng xuất thì đóng ngay.

## Kiểm tra bằng Postman

Dùng board/card và tài khoản **test** bạn đang kiểm tra; không đưa token vào query, tài liệu, console hay log. Không cần sửa collection Postman hiện có.

1. Tạo request GET riêng tới `{{baseUrl}}/api/boards/{{boardId}}/events`, Authorization chọn Bearer Token bằng biến cục bộ đang có. Gửi và giữ kết nối mở; phải nhận SSE, comment kết nối và heartbeat. Với công cụ có request timeout, dùng timeout đủ dài cho thao tác thử.
2. Ở request/tab khác gửi `PATCH {{baseUrl}}/api/cards/{{cardId}}/due-date` với cùng cơ chế Authorization, JSON:

   ```json
   { "dueDate": "2026-12-04T08:30:00.000Z" }
   ```

3. PATCH trả 200 theo contract cũ; GET SSE nhận `card.dueDate.updated` có board/card đúng và thời gian UTC. Đọc lại Calendar theo khoảng tháng tương ứng để đối chiếu dữ liệu đã lưu.
4. PATCH `{ "dueDate": null }`: SSE nhận `dueDate: null`, Calendar bỏ thẻ khỏi ngày cũ, danh sách chưa lên lịch có lại thẻ.
5. Kết nối board B không nhận event board A. Observer có thể mở stream nhưng PATCH bị 403. Thiếu Bearer trả 401; tài khoản ngoài board trả 403.
6. Thử mất quyền trong khi kết nối mở: stream đóng ở heartbeat tiếp theo hoặc trước event tiếp theo. Thử access token hết hạn: stream đóng, mở lại với token cũ bị 401. Hủy request SSE rồi mở lại và refetch để kiểm tra phục hồi.

## Checklist tích hợp hai tab FE (chưa kiểm chứng trong task BE)

- [ ] Tab A/B cùng board; A kéo thẻ sang ngày khác, B refetch và hiển thị đúng, không refresh trang.
- [ ] Kéo qua tháng, đổi khoảng Calendar và refetch đúng khoảng hiện tại.
- [ ] Xóa hạn chót: cả hai tab bỏ thẻ khỏi Calendar và cập nhật danh sách chưa lên lịch.
- [ ] B là Observer: nhận thay đổi từ A nhưng không được sửa.
- [ ] Hai board khác nhau không nhận chéo; đổi board hủy stream cũ và request/refetch cũ.
- [ ] Mất mạng rồi nối lại: refetch khôi phục dữ liệu dù đã bỏ lỡ event.
- [ ] Hết hạn access token: refresh và reconnect; mất quyền: dừng; đăng xuất: không còn stream/retry.
- [ ] Nhiều thao tác nhanh không để response refetch cũ ghi đè trạng thái mới.

## Giới hạn vận hành

Bản đầu chạy trong **một tiến trình BE**. Mỗi `buildApp` có hub riêng; nhiều instance cần kênh pub/sub dùng chung để chuyển event giữa các instance. Không thêm Redis, migration hay FE ở đây. Event là thông báo best effort, không có outbox: process chết giữa commit và publish có thể mất event, được khôi phục dữ liệu bằng refetch/reconnect.

Mỗi kết nối có tối đa 32 event chờ kiểm tra quyền, một kiểm tra đang chạy và buffer stream 16 KiB (ngoài buffer HTTP hữu hạn của Node). Queue đầy hoặc backpressure sẽ ngắt client để reconnect/refetch. Listener, timer, stream được dọn khi client ngắt hoặc server `preClose`.

Đăng xuất ở BE hiện thu hồi refresh token; access JWT đã cấp vẫn có hiệu lực tới hạn theo cơ chế auth hiện có. FE phải abort stream khi đăng xuất. Task này không thay đổi contract đăng xuất hay thêm danh sách thu hồi access token.

## Baseline trước sửa

Ngày thực hiện: 2026-11-12. Nhánh: `feature/PBI-029-Keo-the-tren-Calendar-be`.

- BE: 37 test file pass, 4 skip; 641 test pass, 4 skip. Các test PostgreSQL yêu cầu DB cô lập không được bật. Không tái hiện lỗi Timeline PBI-019 từng được báo.
- BE lint: exit 0, 4 warning có sẵn; typecheck: exit 0.
- FE: 26 file pass, 13 suite fail khi import vì thiếu các package `@fullcalendar/*`; 381 test pass. Typecheck lỗi dependency và kiểu liên quan; lint exit 0, 1 warning có sẵn.
- `pnpm` bị ExecutionPolicy và `pnpm.cmd` bị Access denied. Đã dùng entrypoint Node có sẵn, không sửa config/test/dependency để vượt lỗi công cụ.

Các lệnh thay thế thực sự chạy từ root (test chạy trong thư mục app tương ứng):

```powershell
# cwd: apps/api; cùng inventory với script test của BE
node ../../node_modules/vitest/vitest.mjs run --exclude tests/postgres.test.ts --exclude tests/pbi009-postgres.test.ts --exclude tests/card.postgres.test.ts --exclude tests/sql-upgrade.test.ts --exclude tests/reconciliation.test.ts --exclude tests/shared-test-user-postgres.test.ts
# cwd: apps/web
node ../../node_modules/vitest/vitest.mjs run
node ../../node_modules/oxlint/bin/oxlint
node ../../node_modules/typescript/lib/tsc.js -b --noEmit
# cwd: repo root
node node_modules/oxlint/bin/oxlint apps/api/index.ts apps/api/src apps/api/scripts apps/api/tests apps/api/drizzle.config.ts apps/api/drizzle.push.config.ts apps/api/vitest.config.ts
node node_modules/typescript/lib/tsc.js --noEmit -p apps/api/tsconfig.json
```

Chưa thể kết luận toàn bộ PBI-029 hoàn tất trước khi chạy tích hợp FE/hai tab và kiểm tra trên môi trường test thực tế.

## Kết quả kiểm tra sau triển khai

- Test tập trung realtime + dueDate: **42/42 pass**, gồm **26 test mới**. Có HTTP thật trên loopback với fixture tổng hợp, mock repository/SQL client, và fake timer cho heartbeat/expiry/backpressure; không dùng DB hay tài khoản thật.
- Toàn bộ inventory BE, lần chạy cuối: **39 file pass, 4 skip; 667 test pass, 4 skip**.
- Một lần chạy BE trước đó tái hiện lỗi Timeline PBI-019 tại [activity.routes.integration.test.ts](../apps/api/tests/activity.routes.integration.test.ts): Scenario 6 mong `CARD_MOVED` nhưng nhận `CARD_RENAMED` ở vị trí thứ hai. Fixture tiến đồng hồ riêng trong khi Activity Log dùng `new Date()` thực tế; timestamp trùng nhau có thể làm thứ tự phụ thuộc thời điểm chạy. Đây là dấu hiệu lỗi không ổn định đã được lưu ý, không phải kết luận đã sửa. Không thay test/assertion hay code Activity Log.
- BE typecheck pass. BE lint exit 0 với đúng 4 warning baseline, không thêm warning. `git diff --check` pass.
- Không chạy lại FE vì không sửa FE; các giới hạn dependency FE trong baseline vẫn còn. Chưa kiểm chứng PostgreSQL thực, bộ 57 assertions Postman của người dùng, reverse proxy triển khai hoặc FE/hai tab. Giữ nguyên các thay đổi Postman có sẵn; không commit/push/PR.
