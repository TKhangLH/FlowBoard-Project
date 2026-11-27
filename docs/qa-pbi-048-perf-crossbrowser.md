# QA PBI-048 — Hiệu năng FE tải cao, WebSocket và đa trình duyệt

| Trường | Giá trị |
|---|---|
| PBI | PBI-048 — In-app notifications (chuông thông báo) |
| Loại | QA thủ công + đo hiệu năng + cross-browser |
| Nhánh đề xuất | `test/pbi-048-perf-crossbrowser` (không chạy trên `main`) |
| Commit đo | `<điền>` |
| Build đo | `vite build` + `vite preview` (**không** đo trên `vite dev`) |
| Người chạy | `<điền>` |
| Ngày | `<điền>` |
| Kết quả tổng | `<Pass / Fail / Pass có điều kiện>` |

---

## 0. Mục tiêu

1. **Hiệu năng FE dưới tải cao**: board 300 thẻ, 100+ thông báo, burst realtime — xác định chỗ nghẽn và chi phí của `NotificationBell` lên board.
2. **WebSocket dưới tải cao**: đảm bảo 1 socket/tab, không gọi API lặp, reconnect đúng, không loop khi token hết hạn.
3. **Đa trình duyệt**: Chrome / Edge / Firefox / WebKit — realtime sync, CSS popover, điều hướng.
4. **Regression**: bộ test hiện có vẫn xanh trước và sau khi đo.

## 1. Phạm vi

**Trong phạm vi**
- `NotificationBell`, `NotificationPopover`, `NotificationItem`, `NotificationsPage`
- `useNotificationSocket`, `useNotificationStore`, `notificationApi`
- `wsService` (singleton), `useBoardSocket` (tương tác với board)
- `KanbanBoard` ở mức đủ để đo ảnh hưởng của realtime notification

**Ngoài phạm vi** (ghi rõ để không bị đòi hỏi)
- Scale backend (1000+ kết nối), tuning Postgres, đo tải server
- Job `due-soon` chu kỳ 15 phút, email notification (PBI-050)
- Coalescing bình luận (PBI-048 phần BE) — chỉ đo phần FE nhận event
- Safari thật trên macOS (dùng WebKit của Playwright, ghi rõ là xấp xỉ)

## 2. Điều kiện tiên quyết

### 2.1 Hạ tầng
- [ ] PostgreSQL chạy, đã áp dụng `apps/api/drizzle/0015_in_app_notifications.sql`. Để kiểm thử gộp bình luận, áp dụng tiếp `0019_notification_comment_coalescing.sql` và `0020_notification_coalesced_events.sql` theo thứ tự.
- [ ] API chạy ở `:3001` (dev: `pnpm --filter @flowboard/api dev`)
- [ ] **Chỉ dùng DB dev/local**. Không đọc `.env`, không dùng dữ liệu thật, không in token ra report.

### 2.2 Build để đo (bắt buộc)
Số liệu trên `vite dev` không dùng được (không minify, có HMR + React DevTools overhead).

```powershell
pnpm --filter web build
pnpm --filter web exec vite preview --port 4178 --strictPort
```

> ⚠️ **Chặn kỹ thuật**: `apps/web/vite.config.ts` chỉ khai báo `server.proxy`. `vite preview` **không kế thừa** `server.proxy`, nên `/api` và `/ws` sẽ 404 khi chạy preview.
> Cần thêm (commit riêng, `chore:`):
> ```ts
> preview: {
>   port: 4178,
>   proxy: {
>     '/api': { target: 'http://localhost:3001', changeOrigin: true },
>     '/ws': { target: 'ws://localhost:3001', ws: true },
>   },
> },
> ```
> Nếu không muốn sửa config: dựng reverse proxy ngoài (nginx/Caddy) trỏ `/api`, `/ws` về `:3001`. **Không** đo qua `file://` hay static server không proxy.

- [ ] Xác nhận đang chạy bản build: Console không có `[vite] connected`, bundle có hash trong `dist/assets/`

### 2.3 Tài khoản
| Vai | Dùng để |
|---|---|
| **User A** | Người thao tác: comment, gán thẻ, tạo thẻ, đổi due date |
| **User B** | Người quan sát: mở 1–3 trình duyệt, theo dõi badge/popover |
| **User C** (tuỳ chọn) | Thành viên thứ 3 để test mention/nhiều actor trong coalescing |

Tạo user local bằng script có sẵn: `apps/api/scripts/create-local-user.ts` (không tự tạo SQL tay).

### 2.4 Dữ liệu seed (phải cố định giữa các lần đo)

| Hạng mục | Số lượng | Ghi chú |
|---|---|---|
| Workspace | 1 | chứa board test |
| Board | 1 | 300 thẻ |
| List | 5 | 60 thẻ/list |
| Card | **300** | rải đều, có 20% có due date |
| Thông báo cho User B | **120** | 60 chưa đọc + 60 đã đọc, trộn 5 loại |
| Comment trên 1 card | 10 | để test coalescing window 2 phút |
| Seed version | `<hash/mtime>` | ghi vào report để tái lập |

Quy tắc:
- [ ] Seed **trước** mỗi lượt đo trình duyệt (hoặc reset về đúng seed version)
- [ ] Không seed thêm trong lúc đang đo
- [ ] Ghi lại seed version + thời điểm seed vào report

### 2.5 Baseline xanh trước khi đo
```powershell
pnpm --filter web test          # kỳ vọng: 5 file / 52 test pass (gồm NotificationBell.qa.test.tsx)
pnpm --filter web typecheck
pnpm --filter web lint          # 7 warning đã tồn tại trên main — KHÔNG log thành bug
```
- [ ] Đã lưu log baseline vào report

### 2.6 Chuẩn bị trình duyệt
- [ ] Chrome/Edge/Firefox bản mới nhất, **tắt toàn bộ extension**
- [ ] DevTools: Performance, Memory, Network (lọc WS), React DevTools
- [ ] Chỉ mở **1 tab đo** cho mỗi lượt (trừ case nhiều tab)
- [ ] Đăng nhập User B ở tất cả trình duyệt trước khi bắt đầu

## 3. Quy tắc đo (để số liệu tái lập được)

| Quy tắc | Giá trị |
|---|---|
| Số lần lặp | **5 lần/case**, báo cáo **median + p95**, không lấy 1 mẫu |
| CPU | DevTools → Performance → **CPU 4x slowdown** (cố định cho mọi case) |
| Network | **No throttling** cho case local; ghi rõ nếu dùng Fast 3G |
| Cache | Disable cache, xoá storage giữa các lượt |
| Nhiệt độ máy | Nghỉ 30s giữa các lượt, không đo khi máy đang build |
| Cold/Warm | Ghi rõ: cold = hard reload; warm = điều hướng trong SPA |
| Pass Profiler | Pass A: React Profiler + Highlight updates (chỉ để xem ai render). Pass B: không Profiler (để lấy số) |
| LCP | **Không dùng LCP cho route change** (SPA không reset LCP). Dùng `longtask` + `performance.mark` + commit duration |

## 4. Ngưỡng Pass/Fail (chốt trước khi đo)

| # | Chỉ số | Ngưỡng Pass | Cách đo |
|---|---|---|---|
| T1 | Badge latency (HTTP 201 → badge đổi) p95 | **< 300 ms** | Phụ lục A.2 |
| T2 | Long task > 50 ms khi mở board 300 thẻ | **≤ 5** | Phụ lục A.1 |
| T3 | Commit duration lớn nhất khi mở board | **< 200 ms** | React Profiler |
| T4 | FPS khi cuộn `/notifications` (100 item) | **≥ 50** | Performance panel FPS track |
| T5 | Thời gian `loadMore` (20 item) | **< 800 ms** | Network + Profiler |
| T6 | Heap sau 20 lần mở/đóng popover | tăng **< 10 %** | Memory → Heap snapshot |
| T7 | Số socket `/ws` mỗi tab | **= 1** | Network → WS |
| T8 | Số lần `GET /api/notifications/unread-count` mỗi lần mount bell | **= 1** | Network |
| T9 | Số lần reconnect trong 10 s khi token hết hạn | **≤ 2** | Network → WS |
| T10 | Re-render `KanbanBoard` khi chỉ có `notification:new` | **0 lần** | Profiler |
| T11 | Popover không tràn viewport ở 375×667 và 320×568 | không tràn | Ảnh chụp |
| T12 | Số item trong store sau burst 500 notif | **có giới hạn** (ghi số thực tế) | React DevTools |

## 5. Nhóm A — Hiệu năng FE

### A1. Mở board 300 thẻ (cold + warm)
- **Làm**: hard reload `/boards/:id` (cold) → 5 lần; sau đó đi `/` ↔ board (warm) → 5 lần.
- **Ghi**: long task count/max (A.1), commit duration, số DOM node, thời điểm board render xong.
- **Kỳ vọng**: T2, T3 đạt. Không có long task > 500 ms.
- **Dấu hiệu lỗi**: long task dồn ở lúc render list/card; DOM node > 15.000.

### A2. Chuyển view Kanban → Table → List → Calendar
- **Làm**: chuyển 4 view trên cùng board 300 thẻ, mỗi chiều 3 lần.
- **Ghi**: thời gian tới khi view mới ổn định, long task, có giật/blank không.
- **Kỳ vọng**: < 500 ms/view, không reload API lặp lại ngoài dự kiến.
- **Dấu hiệu lỗi**: mỗi lần chuyển view gọi lại toàn bộ danh sách thẻ.

### A3. Burst `notification:new` (30–50 event / vài giây)
- **Làm**: User A comment/gán thẻ liên tiếp trên 1 card (script hoặc thao tác nhanh). User B đứng ở board 300 thẻ, **popover đóng**.
- **Ghi**: T1, T10; Profiler xem component nào commit.
- **Kỳ vọng**: chỉ `NotificationBell` (+ `NotificationPopover` render `null`) commit; **`KanbanBoard` 0 lần**; badge nhảy đúng số, không nhảy lùi.
- **Dấu hiệu lỗi**: board commit theo từng event; badge sai số; có event bị mất.

### A4. Burst `card:updated` (30–50 event / vài giây)
- **Làm**: User A đổi due date/nhãn liên tiếp. User B đứng ở board.
- **Ghi**: commit duration của `KanbanBoard`, long task, FPS.
- **Kỳ vọng**: ghi số thực tế; `KanbanBoard` **không virtualization** nên đây là điểm gãy chính khi 300 thẻ.
- **Dấu hiệu lỗi**: mỗi event commit > 100 ms; rơi frame; input bị block.

### A5. Mở/đóng popover 20 lần + Heap snapshot
- **Làm**: mở/đóng chuông 20 lần (có 5 lần mở rồi đóng bằng `Esc`, 5 lần click outside). Sau đó Heap snapshot ×3 (sau 5, 10, 20 lần).
- **Ghi**: T6, số listener `mousedown`/`keydown` còn sống (qua `getEventListeners(document)` trong Console), heap size.
- **Kỳ vọng**: listener không tăng dần; heap ổn định; không có `NotificationItem` bị giữ lại sau khi đóng.
- **Dấu hiệu lỗi**: listener tăng tuyến tính → rò rỉ do effect không cleanup.

### A6. `/notifications` — cuộn danh sách dài + `loadMore`
- **Làm**: mở `/notifications` với 120 thông báo; bấm "Tải thêm thông báo cũ hơn" 5 lần (20 → 120 item); cuộn hết danh sách 3 lần.
- **Ghi**: T4, T5; thời gian phản hồi nút; có nháy/blank khi append không.
- **Kỳ vọng**: mỗi lần `loadMore` đúng 20 item, không trùng id, không reset scroll.
- **Dấu hiệu lỗi**: append trùng item; scroll nhảy về đầu; `isLoading` kẹt `true`.

### A7. Store phình do realtime (không mở popover)
- **Làm**: đứng ở board, **không mở popover**, cho User A bắn **500** notification trong ~2 phút.
- **Ghi**: T12 (độ dài `notifications` trong React DevTools), heap, thời gian xử lý 100 event cuối so với 100 event đầu.
- **Kỳ vọng**: có giới hạn (ví dụ ≤ 100) hoặc ít nhất không tăng vô hạn.
- **Dấu hiệu lỗi**: mảng dài vô hạn + mỗi event copy toàn mảng → chi phí tăng dần (O(n²) tích luỹ).

### A8. Baseline: cùng board **không có** `NotificationBell`
- **Làm**: đo A1/A3 với một bản build tạm ẩn bell (hoặc đo trên board không render header bell) để tách chi phí.
- **Ghi**: chênh lệch long task/commit so với A1.
- **Kỳ vọng**: chi phí bell ≈ 0 khi popover đóng.
- **Mục đích**: nếu A1 fail, biết ngay có phải do bell hay do board.

### A9. Điều hướng qua lại `/boards/:id` ↔ `/notifications` 20 lần
- **Làm**: 20 vòng điều hướng, mỗi vòng chờ 500 ms.
- **Ghi**: heap sau mỗi 5 vòng, số socket, số listener, thời gian mount lại.
- **Kỳ vọng**: T7 vẫn = 1; heap không tăng đơn điệu.
- **Dấu hiệu lỗi**: socket tăng dần; listener WS tăng dần; mỗi lần vào `/notifications` gọi `unread-count` + list trùng.

## 6. Nhóm B — WebSocket dưới tải

### B1. Đúng 1 socket / tab
- **Làm**: mở Network → WS; đi `/` → `/boards/:id` → `/profile` → `/notifications` → quay lại.
- **Ghi**: T7, danh sách frame `join_board` / `leave_board`.
- **Kỳ vọng**: 1 kết nối `/ws` duy nhất tồn tại suốt phiên (singleton `wsService`), không tạo socket mới khi đổi route.
- **Dấu hiệu lỗi**: 2–3 socket song song; socket cũ không đóng; `join_board` lặp vô hạn.

### B2. Không gọi API lặp
- **Làm**: đứng yên 2 phút ở board, không thao tác.
- **Ghi**: T8, số request `unread-count` và `/api/notifications`.
- **Kỳ vọng**: `unread-count` = 1 lần/lần mount bell, **không polling**; không có request định kỳ.
- **Dấu hiệu lỗi**: request mỗi 10–30 s; request lặp sau mỗi event.

### B3. 10–30 kết nối đồng thời + burst 30–50 event
- **Làm**: chạy script Phụ lục C với 20 kết nối (mỗi kết nối `clientId` riêng) cho User B; sau đó User A bắn 30–50 event.
- **Ghi**: T1 (p50/p95), số event nhận được/khớp số bắn, thứ tự, có trùng/thiếu không.
- **Kỳ vọng**: không mất event; không trùng; badge cuối = số chưa đọc thật.
- **Dấu hiệu lỗi**: mất event khi burst; badge lệch; server đóng kết nối do backlog.

### B4. Offline 5 s → Online
- **Làm**: DevTools → Network → Offline 5 s (trong lúc User A bắn 10 event) → Online.
- **Ghi**: thời gian tới khi badge đúng; có `connection:reconnected` không; có gọi `fetchNotifications(true)`/`fetchUnreadCount()` bù không; **kích thước request `fetchBoards` sau reconnect** (vì `useBoardSocket` refetch toàn bộ board).
- **Kỳ vọng**: tự nối lại; bù đúng số chưa đọc; không mất event.
- **Dấu hiệu lỗi**: badge thiếu vĩnh viễn; reconnect ồ ạt; refetch toàn bộ board gây spike > 2 s.

### B5. Access token hết hạn (4401) — **case trọng tâm**
- **Chuẩn bị**: chạy API dev với TTL ngắn (biến môi trường của process, **không sửa `.env`**):
  ```powershell
  $env:AUTH_ACCESS_TTL_SECONDS = '90'
  pnpm --filter @flowboard/api dev
  ```
  Đăng nhập lại, đứng ở board, **không thao tác gì** để không có HTTP request nào refresh token.
- **Ghi**: số lần đóng/mở WS trong 10 s sau khi token hết hạn (T9), mã close, log Console, có gọi `/api/auth/refresh` không.
- **Kỳ vọng**: gọi `/api/auth/refresh` **1 lần** → reconnect **1 lần** với token mới.
- **Dấu hiệu lỗi (dự kiến gặp)**: WS đóng 4401 lặp lại **~1 lần/giây vô hạn**, không có request refresh nào. Nguyên nhân trong code: `useNotificationSocket.ts` chỉ `setTimeout(connect, 1000)` với token cũ; `wsService.setAuthFailureCallback` không được wire ở đâu; HTTP có refresh (`api.ts` → `/api/auth/refresh`) nhưng WS không dùng.
- **Cách xác nhận thêm**: mở popover (gọi list → 401 → refresh) rồi xem loop có tự dừng không. Nếu dừng → xác nhận nguyên nhân "chỉ refresh khi có HTTP request".

### B6. 4403 (mất quyền) — không được reconnect
- **Làm**: xoá User B khỏi board (hoặc hạ quyền) trong lúc đang mở board.
- **Ghi**: mã close, có reconnect không.
- **Kỳ vọng**: **không** reconnect, không spam; UI báo mất quyền hoặc rời board.
- **Dấu hiệu lỗi**: loop reconnect vào board không còn quyền.

### B7. Heartbeat / kết nối chết
- **Làm**: tạm treo tiến trình API 40 s (Suspend Process) rồi resume; hoặc rút mạng ở tầng OS.
- **Ghi**: thời gian phát hiện chết, số lần reconnect, badge sau khi hồi.
- **Kỳ vọng**: phát hiện trong ≤ 2 chu kỳ ping (25 s), nối lại, dữ liệu đúng.
- **Dấu hiệu lỗi**: socket "OPEN" nhưng không nhận gì; không tự phục hồi.

### B8. Nhiều tab cùng user
- **Làm**: 2 tab cùng browser, cùng User B. Tab 1 bấm "Đã đọc tất cả".
- **Ghi**: badge tab 2 về 0 trong bao lâu; danh sách tab 2 cập nhật không.
- **Kỳ vọng**: đồng bộ qua `notification:read_all` < 500 ms.
- **Dấu hiệu lỗi**: tab 2 vẫn hiện số cũ cho tới khi reload.

## 7. Nhóm C — Đa trình duyệt

### C0. Ma trận

| # | Case | Chrome | Edge | Firefox | WebKit |
|---|---|---|---|---|---|
| C1 | Badge nhảy khi User A thao tác | ☐ | ☐ | ☐ | ☐ |
| C2 | "Đã đọc tất cả" đồng bộ 3 trình duyệt | ☐ | ☐ | ☐ | ☐ |
| C3 | Popover hiển thị đúng (blur, bo góc, bóng) | ☐ | ☐ | ☐ | ☐ |
| C4 | Popover không tràn ở 375×667 | ☐ | ☐ | ☐ | ☐ |
| C5 | Popover không tràn ở 320×568 + zoom 200 % | ☐ | ☐ | ☐ | ☐ |
| C6 | Cuộn trong popover (max-h 380px) mượt | ☐ | ☐ | ☐ | ☐ |
| C7 | Click item → `/boards/:id?cardId=...` mở đúng card | ☐ | ☐ | ☐ | ☐ |
| C8 | `Esc` đóng, click outside đóng, focus không kẹt | ☐ | ☐ | ☐ | ☐ |
| C9 | `/notifications`: filter + loadMore + mark-all | ☐ | ☐ | ☐ | ☐ |
| C10 | Badge `99+` không vỡ layout | ☐ | ☐ | ☐ | ☐ |

### C-lưu ý kỹ thuật
- `apps/web/playwright.config.ts` hiện chỉ có `channel: 'chrome'` và **chỉ start Vite**, không start API → không dùng để test realtime thật.
- Dùng config riêng theo đúng tiền lệ `apps/web/e2e/comments-harness.playwright.config.ts` (Phụ lục D).
- Rủi ro CSS cần soi kỹ ở Firefox/WebKit: `backdrop-blur-xl` (dòng 59 `NotificationPopover.tsx`), `animate-scaleIn`, `animate-fadeIn`, `min-w-[1rem]`, CSS variables `--clr-*`.
- Điều hướng dùng `window.history.pushState` + `PopStateEvent` (không router) → kiểm tra back/forward ở từng engine.
- Ghi rõ phiên bản trình duyệt vào report.

## 8. Nhóm D — A11y & responsive (chạy song song C)

- [ ] `aria-label` bell có số chưa đọc; `aria-expanded` đổi đúng
- [ ] `role="dialog"` + `aria-label="Hộp thông báo"`; `Esc` đóng
- [ ] Điều hướng bằng `Tab` tới bell và từng item; focus ring thấy rõ
- [ ] Contrast badge trắng trên `rose-500`
- [ ] 375×667: header không xuống dòng, popover `w-80` vẫn vừa
- [ ] Zoom 200 %: không mất nút "Xem tất cả"

## 9. Nhóm E — Regression tự động

- [ ] `pnpm --filter web test` — 52 test pass
- [ ] `pnpm --filter web typecheck`
- [ ] `pnpm --filter web lint` — chỉ 7 warning đã biết
- [ ] `pnpm --filter web exec playwright test -c playwright.config.ts` — bộ e2e hiện có vẫn xanh
- [ ] Playwright notifications (Phụ lục D) chạy 3 engine

## 10. Thứ tự thực thi & thời lượng

| Bước | Nội dung | Thời lượng |
|---|---|---|
| 1 | Chuẩn bị môi trường, build preview, seed, baseline xanh | 60–90 phút |
| 2 | Nhóm B5 + B7 (rẻ, dễ ra bug thật) | 30 phút |
| 3 | Nhóm A1–A4 (perf chính) | 120 phút |
| 4 | A5–A9 (memory + điều hướng) | 90 phút |
| 5 | Nhóm B1–B4, B6, B8 | 90 phút |
| 6 | Nhóm C + D (4 engine) | 120 phút |
| 7 | Nhóm E + viết report + log bug | 60 phút |

## 11. Mẫu ghi kết quả

### 11.1 Nhật ký môi trường
| Trường | Giá trị |
|---|---|
| OS / CPU / RAM | |
| Chrome / Edge / Firefox / WebKit | |
| Commit | |
| Build (`dist` hash) | |
| API port / DB | |
| Seed version | |
| Ngày seed | |

### 11.2 Bảng kết quả
| Case | Median | p95 | Ngưỡng | Kết quả | Ghi chú |
|---|---|---|---|---|---|
| A1 cold | | | T2/T3 | ☐ Pass ☐ Fail | |
| A3 burst notif | | | T1/T10 | ☐ Pass ☐ Fail | |
| A5 heap 20 lần | | | T6 | ☐ Pass ☐ Fail | |
| A6 loadMore | | | T5 | ☐ Pass ☐ Fail | |
| A7 store length | | | T12 | ☐ Pass ☐ Fail | |
| B1 socket | | | T7 | ☐ Pass ☐ Fail | |
| B2 unread-count | | | T8 | ☐ Pass ☐ Fail | |
| B5 4401 | | | T9 | ☐ Pass ☐ Fail | |

### 11.3 Mẫu bug

```md
## [PBI-048][<Browser>] <Tiêu đề ngắn>

- **ID**: QA048-<số>
- **Mức độ**: Critical / High / Medium / Low
- **Môi trường**: <browser + version> · <OS> · build <hash> · commit <sha> · 300 thẻ / 120 notif / <N> kết nối WS
- **Điều kiện**: <TTL token, seed version, có/không mở popover>
- **Các bước tái hiện**:
  1.
  2.
  3.
- **Kết quả thực tế**:
- **Kỳ vọng**:
- **Ảnh hưởng**: <số user/tab, có chặn release không, tần suất>
- **Bằng chứng**: screenshot / console log / WS frame / Performance trace (`<đường dẫn file>`)
- **Baseline**: <số đo trước fix nếu có>
- **Ghi chú tái lập**: <độ ổn định 5/5 lần>
```

### 11.4 Quy ước bằng chứng
- Trace/screenshot đặt trong `node_modules/.cache/qa-pbi048/` (không commit file nặng)
- Không dán token, cookie, email thật vào report
- Mỗi bug phải có **số lần tái hiện / tổng số lần thử**

## 12. Definition of Done

- [ ] Đủ 4 nhóm A/B/C/D chạy xong, có bảng kết quả điền đầy đủ
- [ ] Mọi case Fail đều có bug kèm bằng chứng + số lần tái hiện
- [ ] Mọi case Pass có số liệu thực tế, không chỉ tick
- [ ] Đã xác nhận 3 rủi ro trọng tâm: **4401 loop**, **store tăng vô hạn**, **badge latency p95**
- [ ] Báo cáo nằm ở `docs/qa-pbi-048-perf-crossbrowser.md` (mục 11 điền vào)
- [ ] Nhóm E xanh, không phát sinh warning mới

---

## Phụ lục A — Snippet đo nhanh trong DevTools Console

### A.1 Long task
```js
// Dán trước khi thao tác
window.__lt = []
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    window.__lt.push({ start: Math.round(e.startTime), ms: Math.round(e.duration) })
  }
}).observe({ type: 'longtask', buffered: true })

// Sau khi thao tác xong
console.table(window.__lt)
console.log('count>50ms:', window.__lt.filter(x => x.ms > 50).length)
```

### A.2 Badge latency (T1)
```js
// 1) Đặt mốc 0 ngay trước khi User A bấm gửi (hoặc đọc timestamp frame WS trong Network)
performance.mark('qa-start')

// 2) Theo dõi badge
const bell = document.querySelector('button[aria-haspopup="dialog"]')
new MutationObserver(() => {
  const label = bell?.getAttribute('aria-label') ?? ''
  const m = label.match(/(\d+)\s*thông báo/)
  if (m) console.log('badge =', m[1], '| ms =', Math.round(performance.now() - performance.getEntriesByName('qa-start')[0].startTime))
}).observe(bell, { attributes: true, childList: true, subtree: true, characterData: true })
```
> Chính xác hơn: lấy timestamp frame `notification:new` trong Network → WS, so với timestamp mutation ở trên.

### A.3 Kiểm tra listener rò rỉ
```js
getEventListeners(document)            // Chrome/Edge: phải ổn định sau khi đóng popover
document.querySelectorAll('[role="dialog"]').length   // phải = 0 khi đóng
```

### A.4 Đếm socket bằng Playwright
```ts
const sockets: string[] = []
page.on('websocket', ws => sockets.push(ws.url()))
// ... điều hướng ...
expect(sockets).toHaveLength(1)
```

## Phụ lục B — Seed skeleton

Không tự viết SQL chen vào schema; ưu tiên:
1. `apps/api/scripts/create-local-user.ts` để tạo User A/B/C
2. Tạo workspace/board/list/card qua UI hoặc Postman
3. Script seed đặt tại `apps/api/scripts/seed-pbi048-qa.ts`, mẫu theo `seed-view-types.ts`

```ts
// apps/api/scripts/seed-pbi048-qa.ts  (khung)
// Mục tiêu: 1 board · 5 list · 300 card · 120 notification cho User B
// Nguyên tắc:
//  - Idempotent: chạy lại không nhân đôi dữ liệu (dùng tiền tố "QA048-" trong title)
//  - In ra seed version = hash của (boardId + số card + số notif + thời điểm)
//  - Không đọc .env; dùng cùng cấu hình DB như API dev
//  - Không log token
```

Checklist seed:
- [ ] 300 card, 60/list, 20 % có `dueDate`
- [ ] 120 notification: 60 unread + 60 read, đủ 5 `type`
- [ ] 1 card có 10 comment liên tiếp (test coalescing window 2 phút)
- [ ] Ghi seed version vào report

## Phụ lục C — Script burst WebSocket

```js
// apps/api/.cache/qa-ws-burst.mjs
// Chạy: $env:QA_WS_TOKEN='<access token User B>'; node apps/api/.cache/qa-ws-burst.mjs
import { WebSocket } from 'ws'

const BASE = process.env.QA_WS_BASE ?? 'ws://127.0.0.1:3001/ws'
const TOKEN = process.env.QA_WS_TOKEN
const N = Number(process.env.QA_CONN ?? 20)

if (!TOKEN) throw new Error('Thiếu QA_WS_TOKEN (lấy từ DevTools > Application > Local Storage)')

const stats = { open: 0, events: 0, first: null, last: null }

for (let i = 0; i < N; i++) {
  const url = `${BASE}?token=${TOKEN}&clientId=qa-${i}`
  const ws = new WebSocket(url)

  ws.on('open', () => { stats.open++ })
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw))
    if (msg.type === 'notification:new') {
      const t = Date.now()
      stats.events++
      stats.first ??= t
      stats.last = t
    }
  })
  ws.on('close', (code) => console.log(`conn ${i} closed`, code))
  ws.on('error', (e) => console.error(`conn ${i}`, e.message))
}

setInterval(() => {
  console.log(`open=${stats.open}/${N} events=${stats.events}`)
}, 5000)
```
- Mỗi kết nối dùng `clientId` riêng (mô phỏng tab khác nhau)
- Không in token ra log/report
- Dùng script này cho B3; đo fan-out phía server, còn T1 đo phía UI

## Phụ lục D — Playwright config riêng (3 engine)

```ts
// apps/web/e2e/notifications.playwright.config.ts
import { defineConfig, devices } from '@playwright/test'

// Không khai báo webServer: dùng FE (preview) do người chạy dựng sẵn.
// Theo mẫu comments-harness.playwright.config.ts
export default defineConfig({
  testDir: '.',
  testMatch: 'notifications.*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  outputDir: '../node_modules/.cache/qa-pbi048-playwright',
  reporter: [['list'], ['html', { outputFolder: '../node_modules/.cache/qa-pbi048-report', open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4178',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } },
  ],
})
```
```powershell
pnpm --filter web exec playwright install chromium firefox webkit
pnpm --filter web exec playwright test -c e2e/notifications.playwright.config.ts
```

Phân tách 2 chế độ để không phá CI:
| Mode | Backend | Dùng cho |
|---|---|---|
| **mock** (`isMockMode()`) | Không cần | UI, CSS, responsive, a11y, điều hướng |
| **real** | API + DB + seed | realtime, WS, badge latency, read-all sync |

## Phụ lục E — Rủi ro đã biết từ code (đánh trước)

| # | Rủi ro | Vị trí | Case kiểm tra | Mức dự kiến |
|---|---|---|---|---|
| R1 | 4401 → reconnect 1 s/lần với token cũ, không refresh, `setAuthFailureCallback` không được wire | `useNotificationSocket.ts` (4401), `websocket.ts` (callback) | **B5** | High |
| R2 | `notifications` append vô hạn, mỗi event copy + `some()` O(n) | `useNotificationStore.handleNewNotification` | **A7** | Medium |
| R3 | `NotificationPopover` subscribe store cả khi đóng (`return null` sau khi subscribe) | `NotificationPopover.tsx` | A3, A5 | Low |
| R4 | Không virtualization; `KanbanBoard` map toàn bộ list/card | `KanbanBoard.tsx` | A1, A4 | Medium |
| R5 | Reconnect kéo `fetchBoards(workspaceId)` toàn bộ | `useBoardSocket.ts` (reconnected) | B4 | Medium |
| R6 | `setTimeout(connect, 1000)` không clear khi unmount | `useNotificationSocket.ts` | A9 | Low |
| R7 | `vite preview` không có proxy `/api`, `/ws` | `vite.config.ts` | Tiên quyết 2.2 | Chặn đo |
| R8 | Playwright gốc chỉ `channel: 'chrome'`, không start API | `playwright.config.ts` | Nhóm C | Chặn đo |
| R9 | Badge `99+` có thể vỡ layout ở mobile | `NotificationBell.tsx` | C10 | Low |

> R1 và R2 gần như chắc chắn tái hiện. Nếu thời gian hạn chế, chạy **B5 → A7 → A3** trước.
