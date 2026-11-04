# PBI-017: tích hợp hạn chót FE/BE

Đối chiếu lại trực tiếp với BE đã merge tại HEAD `29e8b84`, trên nhánh
`feature/PBI-017-han-chot-card-fe-v2` (2026-11-04). Code Card, chuẩn hóa
envelope và migration không khác bản BE đã tích hợp trước đó tại
`fef13a86c60116ec1d8224059cb3403d7089869b`. Không cần đổi logic FE;
không checkout/merge, ghi Git hay sửa BE/schema.

FE gọi `PATCH /api/cards/:id/due-date` qua `apiRequest`, gửi `{ dueDate }`
với ISO UTC hoặc `null`. Đọc `data: CardDto`, kiểm tra ID/schema, giữ
`error.code/message`. Chỉ ghi trường hạn chót sau response thành công;
không lưu local khi lỗi. Pending chặn save/remove lặp, lỗi giữ draft để retry.
Response muộn bị loại khi rời Board, mất Card/quyền hoặc đổi phiên, kể cả
trong refresh token. Nhãn/title/vị trí DnD dùng trạng thái mới nhất; cảnh báo
quá hạn tiếp tục tính theo đồng hồ và List hiện tại, không dùng snapshot server.

API mode là mặc định; Vite proxy `/api` đến `http://localhost:3001`.
Entrypoint BE hiện tại nối PostgreSQL repository → service → Card routes;
`buildApp` chuẩn hóa lỗi route thành `{ error: { code, message } }`.
PATCH nhận body strict `{ dueDate: string | null }`, trả `data: CardDto`
với ISO UTC/null và `isOverdue`. BE dùng `Date.parse` để kiểm tra chuỗi;
FE kiểm tra chặt hơn và luôn gửi ISO UTC. Quyền `card.update` cho Admin/Member,
Observer nhận `403 FORBIDDEN`, khớp quyền editor FE. Backend main cũ chưa có
route không được coi là tương thích; 404 giữ draft, không fallback.
Dev mock dùng `/?data=mock`, qua cùng adapter/client với envelope chuẩn.
ID dễ đọc của dữ liệu demo được ánh xạ UUID riêng ở mock transport.
Mock chỉ mô phỏng response, không phải bằng chứng đã persist PostgreSQL.

## Phần BE còn thiếu

- Source schema khai báo `due_date`, repository PATCH ghi cột đó và trả ISO/null.
  Journal đăng ký đến `0003_board_children_schema`, nhưng SQL tạo `cards`
  chưa có `due_date`; không thấy migration bổ sung cột này. Chưa xác minh
  hay thay đổi database thực tế, không chạy `db:push`.
- Chưa có API production đọc Lists/Cards. GET Board chỉ trả metadata;
  response create/rename/move có `dueDate` không thay thế API đọc sau F5.
  FE hiện giữ Lists/Cards qua cache, nên F5 từ cache không chứng minh server
  đã lưu. Không thêm endpoint đọc giả định.

## Kiểm chứng

`dueDateApi.test.ts`, `dueDateIntegration.test.tsx` và
`e2e/due-date-api.spec.ts` dùng transport/HTTP giả lập và dữ liệu tổng hợp.
Chưa kiểm thử HTTP thật với PostgreSQL: máy có dịch vụ `postgresql-x64-18`
đang chạy, nhưng chưa xác nhận được database local cô lập cùng cấu hình truy
cập phù hợp. Không kết nối dịch vụ đó, database chung hay Supabase; không đọc
`.env`, không sửa schema hoặc chạy `db:push`. Migration `due_date` còn thiếu
là blocker triển khai. Chưa xác nhận PATCH → database → F5 đọc lại từ server.

`CardDueDate.test.tsx`/`e2e/due-date.spec.ts` kiểm tra luồng async theo
contract mới: chờ response, PATCH ISO UTC/null, không hiển thị trạng thái
chưa lưu sau thành công. Vẫn giữ các ca nhãn, DnD, quyền, hủy draft và
cảnh báo quá hạn theo thời gian. Bộ integration kiểm tra pending, lỗi giữ
draft để retry, không fallback và loại response cũ.

Kết quả hiện tại:

- `pnpm.cmd --filter web test`: 264 pass / 19 file, gồm 35 test adapter và
  integration dùng API giả lập.
- `pnpm.cmd --filter @flowboard/api exec vitest run tests/card.due-date.test.ts`:
  16 pass, dùng router/service BE thật với Fastify inject và repository bộ nhớ.
  Đây không phải HTTP qua socket hoặc kiểm thử lưu PostgreSQL.
- Browser Chrome: toàn bộ 18 test pass, exit 0, gồm `due-date`, `due-date-api`,
  Labels và DnD. Chạy Vite riêng và Playwright CLI với cùng thiết lập browser;
  config tạm bỏ quản lý server nằm trong cache, không sửa config dự án.
  Cách này tránh tiến trình bị treo ở bước dọn dev server của lần chạy mặc định.
- `pnpm.cmd lint`: pass (4 warning BE có sẵn); `git diff --check`: pass.
- `pnpm.cmd typecheck` và `pnpm.cmd build`: pass cho cả FE/BE của checkout
  hiện tại. Hai warning dynamic import của mock là do cố ý trì hoãn khởi tạo
  store/auth, không dùng để tách chunk. Các check này không phải kiểm thử
  lưu DB qua HTTP thật.
