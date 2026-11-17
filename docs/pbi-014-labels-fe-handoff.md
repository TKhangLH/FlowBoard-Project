# PBI-014 — Quản lý nhãn cho thẻ (FE)

Issue #46. PR sau này: **Updates #46**.

## Baseline và phạm vi

- Nhánh sẵn có: `feature/PBI-014-nhan-card-fe`; HEAD ban đầu `e14a637b1af19e33b48ec70b7019a8fb34e8531c` (baseline main). Working tree ban đầu sạch. Không thực hiện Git ghi.
- Đọc `AGENTS.md`, `docs/features/labels.feature` trước triển khai; giữ nguyên feature PO.
- Chỉ thay đổi FE, test FE/browser và tài liệu. Không sửa BE/schema/migration, không gọi DB hoặc đọc file môi trường/thông tin xác thực thật.
- Hoạt động trên entry `/` của ứng dụng (`http://localhost:5173` khi chạy Vite), không yêu cầu `?data=mock`. Người dùng vẫn đi qua đăng nhập → Workspace → Board hiện có.

## Hành vi

- Board → **Quản lý nhãn** → **Tạo nhãn mới**, tên/màu → **Lưu**. Hỗ trợ chỉnh sửa, hủy form, xóa có xác nhận và hủy xóa.
- Click tiêu đề/nền Card hoặc nút **Chi tiết** mở Modal chi tiết. **Thêm nhãn** mở danh sách checkbox của Board; chọn nhiều nhãn, gỡ bằng checkbox hoặc nút ×. Một ID chỉ được gán một lần.
- `Board.labels` chứa định nghĩa nhãn; `BoardCardItem.labelIds` chỉ chứa ID. Hai nơi hiển thị cùng tra cứu định nghĩa của Board, nên sửa tên/màu cập nhật mọi Card/Modal. Xóa nhãn loại bỏ ID trên mọi Card trong Board đó.
- Không hiển thị hay gán ID thuộc Board khác; data boundary kiểm tra Board, Card và nhãn trước khi đổi state. Board khác không bị thay đổi. Chuyển Board reset Modal/form.
- Badge hiển thị tên và màu; tên màu được bổ sung cho trình đọc màn hình. Palette dùng nền sáng/chữ tối tương phản, độc lập với light/dark theme.
- Admin/Member dùng policy FE hiện có `canBoard(normalizeBoardRole(role), 'card:update')`. Observer chỉ xem; role thiếu/sai bị từ chối chỉnh sửa. Action dữ liệu kiểm tra lại role hiện tại, kể cả khi quyền bị thu hồi trong lúc Modal mở. Đây không phải cấp quyền server.

## Modal, DnD và điểm nối

- Repo chưa có Modal chi tiết Card. Tái sử dụng cách làm native `<dialog>` từ Modal xóa List để tạo khung `shared/components/Modal.tsx`: inert background, nút đóng, Escape, focus ban đầu, vòng Tab/Shift+Tab và trả focus về control mở còn tồn tại.
- `CardDetailsModal` nhận `children` làm điểm ghép các section PBI-016/PBI-017; chưa triển khai hai tính năng đó.
- Modal nằm ngoài cây DnD. Giữ nguyên sensor/ngưỡng kích hoạt, keyboard/touch, chặn click/double-click sau kéo của PBI-012.
- Giữ `SortableKanbanCard.isEditing`, `DroppableCardList.isCardEditing`, `children` cho inline edit của Uyên; khi `isEditing`, không mở chi tiết từ nền Card. Control chuẩn và vùng `data-no-drag` / `data-drag-interactive` không mở chi tiết hoặc kích hoạt kéo. Gesture bắt đầu từ control rồi nhả trên nền Card cũng không mở Modal.
- Nút Chi tiết là entry bàn phím riêng; Space/Enter trên gốc Card vẫn phục vụ DnD.

## Dữ liệu và tích hợp

- Backend có các route nhãn Board và gán nhãn Card được mô tả trong [API Contract](./api-contract.md), và entrypoint hiện đăng ký chúng khi truyền repository/role reader.
- FE hiện **chưa gọi các route này**: `labels/labelData.ts` chỉ cập nhật Board state cục bộ. Không có chế độ API, thao tác “Lưu thay đổi lên máy chủ”, hoặc đồng bộ retry trong implementation hiện tại.
- Vì vậy, **“Thay đổi nhãn chưa lưu lên máy chủ (chỉ trên thiết bị này).”** là trạng thái đúng; labels/assignment không phải dữ liệu dùng chung giữa thiết bị hoặc người dùng.
- Source schema có `labels`/`card_labels`, nhưng migration journal chưa có migration cho List/Card/Labels. `drizzle/reconcile/board-children.sql` không phải migration đã đăng ký và không chứa schema Labels. Cần reconcile database baseline và review migration phù hợp trước khi tuyên bố API sẵn sàng; không dùng `db:push` để bỏ qua reconcile, không chạy migration lên DB dùng chung/production khi chưa được duyệt.
- Giới hạn nền có sẵn: Board metadata API không đọc Lists/Cards. Test browser dùng cache Card/List tổng hợp như suite PBI-012. Việc đọc Card/List từ server vẫn là công việc tích hợp riêng.
- Cache được dùng theo cơ chế hiện tại của repo; đây không phải dữ liệu chia sẻ hoặc cơ chế bảo mật server. Clear storage/xóa Board cache sẽ mất các nhãn FE chưa đồng bộ.

## Lựa chọn FE tạm thời (không phải yêu cầu PO)

- Không tìm thấy giới hạn tên/bảng màu nhãn dùng chung. Tên chỉ trim và bắt buộc không rỗng bằng Zod; không thêm giới hạn độ dài, cấm trùng tên hoặc giới hạn số nhãn.
- FE local hiện chỉ chấp nhận sáu màu: Đỏ, Cam, Xanh lá, Xanh dương, Tím, Xám. Backend hiện nhận chuỗi màu không rỗng, chưa có enum tương ứng; đây là điểm chưa đồng bộ, được ghi trong API Contract.

## File thay đổi

- `apps/web/src/features/boards/types/board.types.ts`: model BoardLabel và label IDs.
- `apps/web/src/features/boards/stores/useBoardStore.ts`: giữ dữ liệu nhãn local khi refetch metadata.
- `apps/web/src/features/boards/labels/labelData.ts`: validation, palette, truy vấn và CRUD/assignment local có kiểm tra quyền.
- `apps/web/src/features/boards/labels/LabelBadge.tsx`: badge tên/màu dùng chung.
- `apps/web/src/features/boards/labels/CardDetailsContext.ts`: truyền Board và callback mở chi tiết.
- `apps/web/src/features/boards/labels/LabelManagerModal.tsx`: UI quản lý nhãn Board.
- `apps/web/src/features/boards/components/CardDetailsModal.tsx`: khung chi tiết và UI gán/gỡ nhãn.
- `apps/web/src/shared/components/Modal.tsx`, `Modal.css`: khung dialog/focus/theme.
- `apps/web/src/features/boards/components/KanbanBoard.tsx`, `KanbanCard.tsx`: tích hợp entry, badge và Modal.
- `apps/web/src/features/boards/dnd/BoardDragDrop.tsx`: truyền trạng thái inline edit xuống Card.
- `apps/web/src/features/boards/labels/labels.test.tsx`: unit/component tests cho nhãn và cache local.
- `apps/web/e2e/labels.spec.ts`: 3 browser test mới.
- `apps/web/e2e/drag-drop.spec.ts`: cập nhật test click tiêu đề đã được duyệt.
- `docs/pbi-014-labels-fe-handoff.md`: tài liệu bàn giao này.

## Kiểm thử

- `pnpm.cmd --filter web test`: **187 passed / 15 files** trong lần kiểm tra hiện tại. Unit/component kiểm tra CRUD local, blank/whitespace, màu sai, trùng tên được phép, nhiều assignment/chống trùng/gỡ, đổi/xóa trên nhiều Card, đồng bộ Kanban/Modal, cách ly Board, quyền trực tiếp và thu hồi quyền, hủy form/xóa, metadata refetch giữ nhãn và DnD giữ assignment; API client có test đọc domain error code.
- `pnpm.cmd --filter web test:browser`: 11 test gồm 8 hồi quy PBI-012 và 3 test nhãn trên entry `/`, không query mock. Bao phủ đủ 6 scenario PO, validation, hủy, gỡ, sửa/xóa cập nhật hai view, focus vòng Tab/Escape/đóng, control không kéo và kéo không mở Modal, Observer.
- Test DnD click tiêu đề được cập nhật sau khi người dùng duyệt: xác nhận Modal thật mở/đóng bằng Escape, giữ nguyên counter/assertion kéo và trailing click. Không bỏ/skipping test.
- Browser dùng API **giả lập** cho Workspace/Board metadata và create/rename sẵn có; Card/List tổng hợp trong cache, không tài khoản thật. Mọi request ngoài fixture bị bắt lỗi; test nhãn xác nhận không có network write. Không phải bằng chứng backend nhãn thật hoặc persistence server.
- Trên Windows, lượt Playwright có webServer tự quản lý treo khi cleanup Vite. Lượt kiểm chứng cuối chạy cùng toàn bộ test/config với Vite test đã chạy và `webServer: undefined` trong config tạm, kết thúc **11 passed**, exit 0. Config tạm được xóa; config chính không đổi.
- `pnpm.cmd --filter web lint`, `pnpm.cmd --filter web typecheck`, `pnpm.cmd --filter web build`, `git diff --check`: **PASS**.
