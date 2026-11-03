# PBI-017 — Đặt hạn chót cho thẻ (FE)

Issue #52. PR sau này: **Updates #52**.

## Baseline và dependency

- Nhánh sẵn có `feature/PBI-017-han-chot-card-fe`, HEAD ban đầu `1cad15714a3331af19e4d72dc51ba4b40736e958`; working tree sạch. Không thực hiện Git ghi.
- Đã đọc `AGENTS.md`, `docs/features/due_date.feature`, model/store và khung Modal PBI-014 trước khi sửa.
- **Dependency: PBI-014** cung cấp `CardDetailsModal`, shared native `Modal`, Card click/focus/Escape, `CardDetailsContext`, model/cache Board và nhãn.
- Tái sử dụng Modal 014; thêm section `CardDueDate` độc lập. Nhãn giữ nguyên và slot `children` vẫn dành cho PBI-016; chưa triển khai người phụ trách.
- Chỉ FE/test/tài liệu. Không sửa BE/schema/migration, không gọi DB hoặc đọc file môi trường/dữ liệu xác thực thật. Feature PO và các test cũ giữ nguyên.

## Sử dụng trên trang chính

1. Mở `http://localhost:5173/`, đăng nhập và vào Workspace → **Xem bảng**.
2. Click Card hoặc nút **Chi tiết** → **Ngày hết hạn**.
3. Chọn **Ngày** và **Giờ**, bấm **Lưu**. Hạn chót xuất hiện trong Modal và mặt trước Card.
4. Mở lại **Ngày hết hạn** để sửa, **Hủy** bản nháp hoặc **Xóa ngày hết hạn**.

Không cần `?data=mock`. Hủy, đóng bằng nút hoặc Escape không ghi bản nháp. Mở lại picker lấy giá trị đã lưu. Xóa loại bỏ ngày giờ và cảnh báo ở cả hai nơi; vẫn hiển thị trạng thái thay đổi local chưa đồng bộ.

## Dữ liệu và quyền

- `BoardCardItem.dueDate?: string | null`: ISO có timezone, giá trị FE tạo ra ở UTC với hậu tố `Z`; `null` là đã xóa. Card cũ thiếu field vẫn hoạt động.
- `dueDateUnsaved?: boolean` đánh dấu thay đổi local trên đúng Card, kể cả xóa. UI ghi **“Hạn chót chưa lưu lên máy chủ (chỉ trên thiết bị này).”**, không thông báo server thành công.
- `dueDateData.save/remove` là boundary tích hợp gọn. Hiện cập nhật `useBoardStore`/cache thiết bị sẵn có, đọc Board/Card mới nhất theo ID bên trong state updater. Chỉ patch field hạn chót, không lấy snapshot Modal ghi đè title/labels/Card khác. Không phát sinh request hạn chót.
- DnD hiện tại giữ object Card/field khi chuyển List. Board metadata refetch giữ Lists/Cards nên hạn chót và cờ local không mất. Cache sống qua điều hướng/F5 theo cơ chế sẵn có; xóa cache sẽ mất dữ liệu local. Đây không phải persistence server hoặc đồng bộ thiết bị/người dùng.
- Tái sử dụng policy `canBoard(normalizeBoardRole(role), 'card:update')`: Admin/Member chỉnh sửa, Observer chỉ xem, role thiếu/sai bị chặn. Boundary kiểm tra role hiện tại mỗi lần save/remove; thu hồi quyền trong khi mở picker sẽ gỡ editor khỏi UI.

## Ngày giờ và timezone

- Chưa tìm thấy quy ước timezone FE dùng chung. **Picker và hiển thị theo timezone địa phương của trình duyệt; lưu instant ISO UTC có timezone.** Ví dụ tại Việt Nam `30/12/2026 17:00` lưu `2026-12-30T10:00:00.000Z`.
- Hiển thị rõ `dd/MM/yyyy HH:mm`, dùng các thành phần giờ địa phương; không parse chuỗi `dd/MM/yyyy` bằng `Date`.
- Native `input[type=date]` và `input[type=time]` là Date/Time Picker; cách vẽ control tùy trình duyệt/locale. Dòng hiển thị sau lưu luôn dùng định dạng yêu cầu.
- Zod kiểm tra cấu trúc đầu vào; dựng Date bằng thành phần số rồi đối chiếu year/month/day/hour/minute để từ chối ngày không tồn tại, giờ sai, trường thiếu hoặc giờ nằm trong khoảng DST bị bỏ qua. Không để JS tự chuẩn hóa sang ngày/giờ khác. Cho phép quá khứ.
- Độ chính xác picker đến phút, giây/millisecond được đặt bằng 0. Không thêm quy tắc hạn chót phải ở tương lai. Ngày lưu không hợp lệ/thiếu timezone không tạo cảnh báo và không render `Invalid Date`.
- Với giờ DST lặp lại, native Date chọn lần xuất hiện theo quy tắc của runtime; không có UI chọn offset riêng. Đổi timezone trình duyệt sẽ hiển thị cùng instant theo giờ địa phương mới. Chưa có timezone theo Board/user từ server.

## Hoàn thành và tự cập nhật cảnh báo

- Model List chưa có metadata hoàn thành. Tạm nhận diện **tên chính xác `Done`**, theo feature PO; không suy từ vị trí cột cuối, không tự thêm tên tương đương.
- Quá hạn khi có ISO hợp lệ, `Date.now() > dueTimestamp` và Card không nằm trong Done. Đúng thời điểm hạn chưa coi quá hạn; sau 1ms thì có cảnh báo.
- Kanban có viền đỏ, badge ngày giờ nền đỏ/chữ tối kèm **“Quá hạn”**; Modal cũng có badge và chữ. Không chỉ truyền đạt trạng thái bằng màu.
- Chuyển vào Done bỏ cảnh báo, chuyển ra tính lại theo List hiện tại. Đổi tên List cũng tính lại; đổi tên Done sang tên khác sẽ không còn coi là hoàn thành. Đây là giới hạn fallback theo tên, cần thay khi có metadata chính thức.
- Hook `useDueDate` đặt timeout tới sau hạn 1ms, tối đa mỗi lần chờ 60 giây; heartbeat 60 giây giúp phản ứng với thay đổi đồng hồ hệ thống. `visibilitychange` và window `focus` tính lại ngay khi quay lại tab. Dọn timeout/listener khi xóa/đổi hạn hoặc unmount. Tab nền có thể bị trình duyệt throttle, quay lại tab sẽ cập nhật.
- Không đổi sensor/click guard PBI-012 hoặc điểm nối inline edit. Picker/nút nằm ngoài cây DnD trong Modal 014. Các test cũ về control không kéo và drag không mở Modal vẫn giữ nguyên.

## API còn thiếu

- Đã khảo sát `apps/api/src/cards/card.schema.ts`, `card.contracts.ts`, `card.routes.ts`, source FE và model List: create/update Card hiện không có hạn chót; update body chỉ nhận title, không có contract hạn chót đã triển khai.
- Không đoán endpoint hoặc mở rộng payload API hiện tại. Chưa có pending/lỗi HTTP cho hạn chót vì chưa có network operation; lỗi validation/quyền/không tìm thấy Card được trả qua boundary và hiển thị trên form.
- Khi BE sẵn sàng: nối boundary qua API client hiện hữu, thống nhất read/write field, timezone và metadata hoàn thành, thêm pending/HTTP errors/auth refresh/401/403, chỉ công bố lưu máy chủ sau response xác nhận. Cần quy tắc hòa giải cache; không tự replay local changes.
- Giới hạn nền PBI-014 vẫn còn: Board metadata API chưa đọc Lists/Cards cho luồng này. Browser suite dùng cache tổng hợp như fixture PBI-012/014. Chưa kiểm chứng persistence hạn chót/backend thật.

## File thay đổi

- `apps/web/src/features/boards/types/board.types.ts`: thêm field hạn chót trên Card.
- `apps/web/src/features/boards/components/CardDetailsModal.tsx`: ghép section 017 vào khung 014.
- `apps/web/src/features/boards/components/KanbanCard.tsx`: ngày giờ, trạng thái local và viền cảnh báo.
- `apps/web/src/features/boards/due-date/dueDate.ts`: validation, timezone/format, policy và Done fallback.
- `apps/web/src/features/boards/due-date/dueDateData.ts`: save/remove local theo ID.
- `apps/web/src/features/boards/due-date/useDueDate.ts`: timer/lifecycle cảnh báo.
- `apps/web/src/features/boards/due-date/DueDateBadge.tsx`: hiển thị chung Kanban/Modal.
- `apps/web/src/features/boards/due-date/CardDueDate.tsx`: section và bản nháp picker.
- `apps/web/src/features/boards/due-date/dueDate.test.ts`, `CardDueDate.test.tsx`: 36 unit/component test mới.
- `apps/web/e2e/due-date.spec.ts`: 4 browser test mới.
- `docs/pbi-017-due-date-fe-handoff.md`: tài liệu bàn giao.

Không thêm dependency; không chỉnh module nhãn, DnD controller hoặc test/fixture 014.

## Kết quả kiểm chứng

- `pnpm.cmd --filter web test`: **221 passed / 16 test files**. Bao phủ đặt/sửa/xóa, hủy/đóng, thiếu/sai ngày giờ, trước/đúng/sau hạn bằng fake clock, timer/tab/focus/cleanup, Done/DnD, quyền, cách ly Card/Board, giữ title/labels mới và metadata refetch.
- Chạy `vitest run src/features/boards/due-date/dueDate.test.ts` riêng dưới `TZ=UTC`, `TZ=Asia/Ho_Chi_Minh`, `TZ=America/New_York`: **22 passed mỗi timezone**; gồm instant UTC mong đợi, round trip địa phương, DST summer và DST gap ở New York.
- Toàn bộ browser suite: **15 passed**, exit 0 (8 DnD, 3 nhãn, 4 hạn chót). Entry `/`, không query mock. Browser 017 dùng timezone Việt Nam, clock kiểm soát; kiểm tra đủ 5 scenario PO, draft, validation, ISO không lệch giờ, nhãn giữ nguyên, Observer và picker không drag.
- Browser dùng **fixture/API giả lập** cho Workspace/Board metadata, create Card và rename List sẵn có, cùng Card/List tổng hợp trong localStorage. Test hạn chót xác nhận không có request ghi trừ PATCH đổi tên List đã định nghĩa trong fixture ở test Done. Không có API hạn chót giả hoặc server-success giả. Không phải bằng chứng backend thật.
- Lượt browser đầu có một locator mới phụ thuộc heading biến mất khi vào chế độ sửa tên List; đã đổi sang List ID ổn định, không bỏ assertion. Các test cũ giữ nguyên.
- Runner Windows vẫn treo ở bước cleanup Vite của `webServer` như 014. Lượt cuối chạy cùng suite/config qua Vite test đang chạy và config tạm chỉ bỏ quản lý webServer, **15 passed (34.1s)**. Không đổi config chính; config tạm được dọn sau kiểm chứng.
- `pnpm.cmd --filter web lint`, `pnpm.cmd --filter web typecheck`, `pnpm.cmd --filter web build`, `git diff --check`: **PASS**. Git chỉ báo cảnh báo chuyển LF/CRLF theo cấu hình hiện tại, không có lỗi whitespace.
