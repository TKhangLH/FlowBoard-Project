# PBI-034 FE — sửa lỗi trước phát hành

Ngày: 28/11/2026. Nhánh: `fearture/PBI-034-sua-loi-FE`. Nền review: `08a9d50` (`origin/main` tại thời điểm triển khai).

FE local đạt lint, typecheck, unit, build và ma trận browser sau sửa. Đủ bằng chứng để mở Draft PR; chưa xác nhận điều kiện merge hoặc nghiệm thu phát hành. CI từ xa, reviewer, Staging, Safari thực tế và phần BE/index/pool/k6 còn cần xác nhận.

Căn cứ: [BDD PBI-034](./features/critical_bug_fixes.feature), [QA PBI-047](./pbi-047-fe-integration-qa.md) và [QA notification PBI-048](./qa-pbi-048-perf-crossbrowser.md).

## Các lỗi đã sửa

| Lỗi / mức độ | Nguyên nhân và hành vi sau sửa | File chính |
| --- | --- | --- |
| 034-FE-01 — High: mất realtime khi token hết hạn | Hook từng tự reconnect bằng token cũ. HTTP và WebSocket nay dùng chung refresh flight; service chặn reconnect cạnh tranh, hủy timer và bỏ callback/frame của thế hệ cũ. Sau refresh thành công, kết nối lại, rejoin Board và resync. | [API client](../apps/web/src/api.ts), [auth store](../apps/web/src/features/auth/stores/useAuthStore.ts), [WebSocket](../apps/web/src/shared/services/websocket.ts), [notification hook](../apps/web/src/features/notifications/hooks/useNotificationSocket.ts) |
| 034-FE-02 — High: notification xuyên tài khoản | Cache toàn cục và rollback/request muộn của A có thể còn trong phiên B. Cache/count/filter/pagination/revision map nay reset theo phiên; request IDs và mutation completion cũ bị vô hiệu hóa. Logout kết thúc phiên local trước khi chờ HTTP. Refresh cùng phiên và cập nhật metadata không xóa cache. | [Notification API](../apps/web/src/features/notifications/api/notificationApi.ts), [notification store](../apps/web/src/features/notifications/stores/useNotificationStore.ts), auth store |
| 034-FE-03 — High: Calendar phát request liên tục | Mảng locales mới mỗi render khiến FullCalendar dựng lại date environment và gọi datesSet. Giữ tham chiếu locales/plugins ổn định và memoize callback ngày. Trace trước sửa ghi 171 range + 171 unscheduled GET trong 5,595 giây trên Chrome; sau sửa kết thúc loading và giữ 4 GET ở lần mở StrictMode. Đây là fixture FE, không phải benchmark BE. | [CalendarView](../apps/web/src/features/boards/calendar/CalendarView.tsx) |
| Calendar mở hai dialog — Medium/P2 | Calendar vừa gọi Board owner vừa mở fallback local. Nay chỉ dùng owner của đúng Board; giữ callback tường minh và fallback khi standalone. | CalendarView |
| QA034-CAL-TITLE — Medium/P2; QA-CAL-01 — Low/P3 | Ở 360px, dot/giờ chiếm hết chiều rộng khiến title bằng 0; toolbar bị ép dòng. Layout mobile dành hàng riêng cho title và bố trí lại toolbar, giữ giờ/trạng thái và các nút điều hướng. Không áp rule mobile lên desktop. | [calendar.css](../apps/web/src/features/boards/calendar/calendar.css) |
| QA034-DND-KEY — Medium/P2: drop bàn phím nhanh đọc target cũ | Target từng phụ thuộc collision/feedback sau smooth scroll. Nay ghi nhận List/index đồng bộ khi nhận Arrow, drop dùng target cuối và vẫn kiểm tra quyền/order/pending/hủy. Mouse/touch tiếp tục dùng collision. Không yêu cầu người dùng chờ placeholder. | [BoardDragDrop](../apps/web/src/features/boards/dnd/BoardDragDrop.tsx) |

Chưa xác nhận lỗi Critical. Rà soát XSS diện rộng thuộc PBI-037.

## Test hồi quy và bằng chứng trước/sau

| Nhóm | Trước sửa | Sau sửa / phạm vi |
| --- | --- | --- |
| Socket/cache đối chiếu baseline HEAD | 12 fail / 4 pass, exit 1; transform chẩn đoán dùng source baseline, không ghi đè working tree | [Session boundary](../apps/web/src/features/notifications/__tests__/session-boundary.test.tsx) và [stale refresh review](../apps/web/src/features/notifications/__tests__/session-refresh-review.test.tsx): expiry 4401/4001, refresh đồng thời/thất bại, rejoin/resync, logout/đổi tài khoản, response/rollback/frame cũ và giữ cache khi refresh cùng phiên |
| Hai dialog Calendar | 1 fail / 2 pass, exit 1 | [Open Card](../apps/web/src/features/boards/calendar/CalendarView.open-card.test.tsx): một dialog do owner quản lý, standalone fallback và ưu tiên callback |
| Calendar request loop | Browser fail vì loading không kết thúc, trace ghi request storm | [Refresh](../apps/web/src/features/boards/calendar/CalendarView.refresh.test.tsx) dùng FullCalendar thật: render ổn định, đổi range/Board và archive revision; [browser request test](../apps/web/e2e/pbi034-calendar.spec.ts) giữ StrictMode và bắt request lặp |
| DnD target bàn phím | 4 fail / 2 pass, exit 1 ở 6 ca ban đầu | [8 ca thứ tự keyboard](../apps/web/src/features/boards/dnd/BoardDragDrop.keyboard-order.test.tsx) đều pass: feedback null/cũ, nhiều phím, chưa đo rect, pending/drop lặp, Escape, quyền bị thu hồi, pointer và rollback |
| Calendar responsive / DnD nhanh | 8 failure Calendar và 8 failure DnD ở ma trận 96 case lịch sử | [Browser regression](../apps/web/e2e/pbi034-responsive-keyboard.spec.ts) kiểm tra geometry/navigation, fast drop không chờ feedback, edit khi pending, Escape, net-zero, inline edit và 409 rollback |

Các test hiện hữu được giữ nguyên. QA-REG-03/04 (focus sau reset mật khẩu và activity sau due-date PATCH) chưa tái hiện ở các lượt sau; không kết luận đã chứng minh flaky hoặc sửa test thiếu bằng chứng.

## Kết quả kiểm chứng

Bảng dưới giữ riêng các lượt; không cộng kết quả hoặc đổi failure lịch sử thành pass.

| Lượt | Unit | Browser | Trạng thái |
| --- | --- | --- | --- |
| Triển khai ban đầu | 1.098 pass, 92 file | 80 pass / 16 fail / 0 skip, exit 1 | 8 Calendar title + 8 DnD nhanh ở 360px còn fail |
| Review và sửa hai dialog | 1.104 pass, 95 file | 15 pass / 1 fail / 0 skip, exit 1 | Firefox 1440 Dark lỗi protocol ở teardown, sau các assertion UI |
| Sau sửa responsive/DnD | **1.112 pass / 0 fail / 0 skip, 96 file**, exit 0 | **144 pass / 0 fail / 0 skip**, exit 0; 0 flaky, không retry | Một lượt ma trận 981,45 giây, bắt đầu `2026-11-28T03:28:03.719Z` |

Ma trận cuối gồm 9 case × 16 tổ hợp: Chrome, Edge, Firefox, WebKit × 360/1440px × Light/Dark (chiều cao 900px). Trong cùng lượt này, cohort 96 case cũ đạt 96/96, gồm nguyên 16 assertion từng fail. Không cộng cohort vào 144 thành một kết quả khác.

| Quality gate FE local sau khi chốt code | Kết quả |
| --- | --- |
| `pnpm --filter web lint` | Exit 0; còn 7 cảnh báo |
| `pnpm --filter web typecheck` | Exit 0 |
| `pnpm --filter web test` | Exit 0; 1.112/1.112, 96 file; 72,48 giây |
| `pnpm --filter web build` | Exit 0; còn cảnh báo chunk >500 kB và ineffective dynamic import |
| Typecheck riêng fixture/spec/config PBI-034 ngoài src | Exit 0; cần bước riêng vì cấu hình ứng dụng chỉ include src |
| `git diff --check` | Exit 0 |

Các lượt nặng chạy tuần tự; worker/timeout/assertion/CI không bị đổi để che lỗi. PowerShell trên máy thực hiện dùng `pnpm.cmd` khi launcher `pnpm.ps1` bị chặn.

### Phạm vi browser và lệnh chạy

Dùng [config ma trận](../apps/web/playwright.pbi034.config.ts), [fixture tổng hợp](../apps/web/e2e/pbi034.fixture.ts), [luồng chính](../apps/web/e2e/pbi034.spec.ts), [bốn view](../apps/web/e2e/pbi034-views.spec.ts), [Calendar request](../apps/web/e2e/pbi034-calendar.spec.ts), [responsive/keyboard](../apps/web/e2e/pbi034-responsive-keyboard.spec.ts) và [review mouse/dialog/reload](../apps/web/e2e/pbi034-review.spec.ts). [Config review](../apps/web/playwright.pbi034-review.config.ts) chọn riêng ca review.

```powershell
pnpm --filter web lint
pnpm --filter web typecheck
pnpm --filter web test
pnpm --filter web build
pnpm --filter web exec playwright test -c playwright.pbi034.config.ts
```

Chrome/Edge dùng channel đã cài; Firefox/WebKit cần runtime Playwright. Máy thực hiện đặt PLAYWRIGHT_BROWSERS_PATH trỏ cache runtime và PLAYWRIGHT_JSON_OUTPUT_FILE/output directory riêng theo lượt để giữ lịch sử. Raw command, log và config hash nằm trong artifact local.

Browser engine và FE thật; HTTP/WebSocket được intercept bằng fixture, Vite dùng envDir:false. Chưa có Fastify/PostgreSQL thật. Không suy diễn thành kiểm chứng JWT/cookie/gateway, quyền BE, tải cao hoặc k6. WebKit không thay thế Safari thực tế. Touch trên mobile thật và bàn phím ảo chưa được kiểm chứng.

## Ảnh tiêu biểu

| Calendar trước sửa responsive, title bị khuất ở 360px | Calendar sau sửa responsive, Chrome 360 Light |
| --- | --- |
| ![Calendar trước sửa](./qa/pbi-034/360-light-calendar.png) | ![Calendar sau sửa](./qa/pbi-034/followup-chrome-360-light-calendar.png) |

Browser sau sửa đo title có chiều rộng 35px ở 360px, toolbar cao 66px, document không tràn ngang; tại 1440px title rộng khoảng 88,66px. Kiểm tra cả Light/Dark, điều hướng tháng và ba chế độ xem.

[Ảnh notification mobile bị cắt](./qa/pbi-034/360-light-notification-clipped.png) giữ bằng chứng backlog. Đây là quan sát lịch sử, chưa có bản sửa hoặc lượt retest xác nhận xử lý.

## Incident và backlog còn mở

| Mục | Trạng thái / bước tiếp theo |
| --- | --- |
| QA034-NOTIF-UI — Medium/P2 | Popover mobile có x=-128px, bị cắt bên trái. Cần sửa neo theo viewport; trang notification đầy đủ là workaround dự kiến, chưa retest trong lượt review |
| QA-ATTACH-01 — Medium/P2 | Sidebar Đính kèm không mở filechooser ở 16/16 tổ hợp lịch sử. [QA cũ](./pbi-047-fe-integration-qa.md) có workaround Thêm → Chọn tệp; chưa kiểm chứng lại upload/workaround trong lượt này |
| Firefox teardown | Review cũ lỗi `browserContext.close` / `Browser.removeBrowserContext` / `_maybeDontRestoreTabs ... undefined` sau assertion UI. Ca cũ 1/1 và đối chứng lifecycle 1/1 sau đó pass; ma trận cuối cũng pass. **Chưa tái hiện lại, chưa rõ nguyên nhân gốc, chưa có bản vá runtime**. Giữ incident mở; nếu tái xuất hiện cần browser/protocol log và minimal reproduction |
| QA-REG-03/04 | Hai failure seed 9 lịch sử chưa tái hiện; giữ bằng chứng và theo dõi |
| 7 lint warning / bundle lớn | Nợ kỹ thuật; chưa có benchmark chứng minh High |

Calendar title/toolbar và DnD nhanh đã được sửa, không còn là backlog mở. Xóa vĩnh viễn Card chưa có trong phần được kiểm chứng; không gọi archive là hard delete.

## Quality gate và bàn giao

[CI frontend](../.github/workflows/ci-cd-staging.yml) khai báo lint → typecheck → unit → build; chưa có browser job PBI-034. Chưa kiểm chứng branch protection hoặc kết quả CI từ xa. Việc browser chưa nằm trong CI không miễn tiêu chí BDD responsive/đa browser.

- [x] FE local quality gate và ma trận synthetic đạt.
- [ ] Reviewer và CI từ xa xác nhận; chốt disposition cho backlog và incident còn mở trước merge/nghiệm thu.
- [ ] Staging với tài khoản A/B/Observer và dữ liệu tổng hợp: auth, refresh HTTP+WS, rejoin, logout/đổi tài khoản khi request pending; kiểm tra cả cookie/server và UI.
- [ ] Staging: tạo/đọc/sửa/archive Card, DnD nhanh và chuột, due date/activity, bốn view, Calendar range/Board/archive/restore, một dialog, quyền Observer ở UI và API.
- [ ] Safari thực tế trên macOS/iOS; mobile touch/bàn phím ảo; xác nhận backlog notification/attachment.
- [ ] BE: index và EXPLAIN/query plan trước/sau, pool max/idle/timeout/leak, k6 bằng dữ liệu giả và cải thiện ít nhất 20% theo BDD, migration/rollback và session/gateway.

## Lưu trữ bằng chứng

Repo chỉ giữ báo cáo này và ba ảnh tiêu biểu. Các báo cáo triển khai/review chi tiết, bản nháp PR, bốn JSON tổng hợp và ảnh bổ sung đã được lưu bản gốc có SHA-256 trong cache local:

`apps/web/node_modules/.cache/pbi034/docs-archive-20261128-8fa4b014/`

Raw test/browser report, trace và log vẫn ở `apps/web/node_modules/.cache/pbi034/`. Cache bị Git ignore, không theo commit và chưa được upload lên PR. Khi mở PR, đính kèm các artifact cần reviewer kiểm tra vào nơi lưu bằng chứng của nhóm; không coi đường dẫn cache là liên kết công khai. Kết quả lịch sử và failure gốc vẫn được bảo toàn trong bản lưu.
