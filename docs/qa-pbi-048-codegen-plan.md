# Kịch bản sinh code cho AI — QA PBI-048

> Tài liệu này là **bản giao việc** cho AI (hoặc dev) sinh ra bộ công cụ QA của PBI-048.
> Mỗi task = **1 phiên làm việc riêng**, 1 nhánh riêng, 1 PR nhỏ.
> Kịch bản đo tương ứng: `docs/qa-pbi-048-perf-crossbrowser.md`.

---

## 0. Cách dùng

1. Chọn **1 task** trong mục 4. Không gộp nhiều task vào 1 phiên.
2. Copy **prompt** ở mục 5 tương ứng, dán vào phiên AI mới (AI không có context cũ).
3. AI **phải trình Implementation Plan trước khi sửa file**. Nếu plan lệch khỏi task card → dừng, sửa plan.
4. Người duyệt kiểm theo **checklist mục 6** trước khi merge.
5. Task sau chỉ bắt đầu khi task trước đã merge (trừ khi ghi rõ "song song được").

## 1. Ràng buộc bất biến (áp cho mọi task)

| # | Quy tắc |
|---|---|
| R1 | **Không** đọc, in, trích dẫn `.env`, token, mật khẩu, `DATABASE_URL`, dữ liệu thật |
| R2 | **Không** sửa test hiện có để "xanh giả"; không `test.skip`, `it.fails`, `expect.soft` để che lỗi |
| R3 | **Không** sửa file ngoài danh sách "File được phép" của task |
| R4 | **Không** làm việc trên `main`; nhánh `test/pbi-048-<slug>` hoặc `fix/pbi-048-<slug>` |
| R5 | Commit theo `feat:` / `fix:` / `test:` / `docs:` — không dùng `chore:` (không có trong quy ước repo) |
| R6 | **Không** bịa endpoint. Muốn biết API nào tồn tại → grep `apps/api/src/**/routes.ts` rồi mới dùng |
| R7 | Nếu gặp chỗ không chắc (schema, endpoint, hành vi) → **dừng và hỏi**, không đoán |
| R8 | Báo cáo cuối phiên phải có: file đã đổi, lệnh đã chạy, output thật, rủi ro còn lại |

## 2. Bối cảnh repo AI phải biết (đã xác minh, không cần dò lại)

| Thành phần | Sự thật |
|---|---|
| Monorepo | pnpm workspace: `apps/api` (Fastify, :3001), `apps/web` (Vite, dev :5173, e2e :4178) |
| API notifications | `GET /api/notifications?limit&offset&status`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all` |
| WebSocket | `ws://…/ws?token=…&clientId=…`; close code `4401` (unauth) / `4403` (forbidden); ping 25 s; `maxPayload` 16 KB |
| Singleton WS | `apps/web/src/shared/services/websocket.ts` → `wsService` (module-level) |
| Hook | `useNotificationSocket(enabled, listVisible)` — subscribe `notification:new` / `:read` / `:read_all` / `connection:reconnected` / `connection:close` |
| Store | `useNotificationStore` — `PAGE_SIZE = 20`, `loadMore`, `listRequestId` guard, **append không giới hạn** |
| Mock mode | `isMockMode()` = `MODE === 'test'` **hoặc** `DEV && ?data=mock` → **chỉ có ở dev server**, không có ở bản preview/build |
| Guard DB | `requireIsolatedDatabase(env, 'local')` bắt buộc: `NODE_ENV=development`, `AUTH_ALLOW_LOCAL_DATABASE=true`, DB loopback tên `flowboard_local*` |
| Script API | TS trong `apps/api/scripts/`, compile bằng `tsconfig.scripts.json` → `.cache/script-tools/scripts/*.js` |
| Playwright | `apps/web/playwright.config.ts` chỉ `channel: 'chrome'`, chỉ start Vite; tiền lệ config riêng: `apps/web/e2e/comments-harness.playwright.config.ts` |
| Test hiện có | `apps/web` có 5 file / 52 test notifications (gồm `NotificationBell.qa.test.tsx` **chưa commit — không được sửa**) |
| Preview proxy | `vite preview` **không** kế thừa `server.proxy` → phải thêm `preview.proxy` |

## 3. Sơ đồ phụ thuộc

```
T1 (preview proxy)
   └─> T6 (realtime spec) ──> T7 (fix 4401, cần duyệt)
T2 (seed script) ────────────┘
T3 (ws burst script)  ── độc lập, song song được với T2
T4 (playwright config)
   └─> T5 (UI spec, mock mode)
   └─> T6
T8 (docs kết quả) — sau khi chạy xong kịch bản đo
```

## 4. Task cards

---

### T1 — Thêm `preview.proxy` để đo trên bản build

**Mục tiêu**: `vite preview` phục vụ được `/api` và `/ws` như dev, để số liệu perf đo trên bản production build.

**File được phép**
- `apps/web/vite.config.ts` (chỉ thêm block `preview`)

**Không được làm**
- Không đổi `server.proxy`, không đổi `envDir`, không thêm plugin
- Không hardcode host/port API khác `http://localhost:3001`

**Hợp đồng**
```ts
preview: {
  port: 4178,
  proxy: {
    '/api': { target: 'http://localhost:3001', changeOrigin: true },
    '/ws': { target: 'ws://localhost:3001', ws: true },
  },
}
```

**Nghiệm thu**
```powershell
pnpm --filter web build
pnpm --filter web exec vite preview --port 4178 --strictPort
# terminal khác:
try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4178/api/notifications/unread-count } catch { $_.Exception.Response.StatusCode.value__ }
# kỳ vọng: 401 (đã tới API) — KHÔNG phải 404
```
- [ ] Mở `http://127.0.0.1:4178`, Network → WS có `/ws` kết nối được (cần API chạy)
- [ ] `pnpm --filter web build` vẫn pass

**Commit**: `test(web): serve /api and /ws from vite preview for QA measurement`

---

### T2 — Script seed dữ liệu QA

**Mục tiêu**: Tạo cố định 1 workspace · 1 board · 5 list · 300 card · 120 notification cho User B, **idempotent**.

**File được phép**
- `apps/api/scripts/seed-pbi048-qa.ts` (mới)
- `apps/api/tsconfig.scripts.json` (thêm 1 dòng vào `include`)
- `apps/api/package.json` (thêm 1 script)

**Không được làm**
- Không tạo migration, không sửa `src/db/schema.ts`
- Không dùng `DATABASE_URL` trực tiếp — **bắt buộc** qua `requireIsolatedDatabase(process.env, 'local')`
- Không log connection string, email, password hash
- Không chèn dữ liệu nếu thiếu opt-in

**Hợp đồng**
- Env: `NODE_ENV=development`, `AUTH_ALLOW_LOCAL_DATABASE=true`, `DATABASE_URL` (do người chạy set trong shell)
- Env tuỳ chọn: `QA048_CARDS=300`, `QA048_NOTIFS=120`, `QA048_BOARD_NAME="QA048 Load Test"`
- Output stdout: `seedVersion=<hash>`, `workspace=<id>`, `board=<id>`, `cards=<n>`, `notifications=<n>`
- Idempotent: chạy 2 lần → số card/notif không đổi
- Mẫu code: `apps/api/scripts/seed-view-types.ts` (drizzle + Pool + `process.argv[1]` guard)
- Lấy user: dùng email từ env `QA048_USER_A_EMAIL` / `QA048_USER_B_EMAIL` (đã tạo bằng `create-local-user.ts`), **không** tạo user trong script này

**Nghiệm thu**
```powershell
$env:NODE_ENV='development'; $env:AUTH_ALLOW_LOCAL_DATABASE='true'
$env:QA048_USER_A_EMAIL='<email A>'; $env:QA048_USER_B_EMAIL='<email B>'
pnpm --filter @flowboard/api run seed:pbi048:qa
# chạy lần 2 → cùng seedVersion, counts không đổi
```
- [ ] 300 card chia 5 list (60/list), 20 % có `dueDate`
- [ ] 120 notification: 60 unread + 60 read, đủ 5 `type` (`card_assigned`, `card_comment`, `comment_mention`, `invitation`, `due_soon`)
- [ ] 1 card có 10 comment liên tiếp (test coalescing window 2 phút)
- [ ] Chạy trên DB không phải `flowboard_local*` → **throw**, không ghi gì

**Commit**: `test(api): add idempotent PBI-048 QA seed script`

---

### T3 — Script burst WebSocket

**Mục tiêu**: Mở N kết nối `/ws` đồng thời cho User B, đếm và đo thời điểm nhận `notification:new`.

**File được phép**
- `apps/api/scripts/qa-ws-burst.ts` (mới)
- `apps/api/tsconfig.scripts.json` (thêm 1 dòng)
- `apps/api/package.json` (thêm script `qa:ws-burst`)

**Không được làm**
- Không tự login/lấy token trong script (token do người chạy truyền qua env)
- Không in token ra stdout/log/file
- Không ghi file kết quả vào repo (chỉ stdout hoặc `node_modules/.cache`)

**Hợp đồng**
- Env: `QA_WS_TOKEN` (bắt buộc), `QA_WS_BASE` (mặc định `ws://127.0.0.1:3001/ws`), `QA_CONN` (mặc định 20), `QA_DURATION_MS` (mặc định 60000)
- Mỗi kết nối dùng `clientId=qa-<i>` riêng
- Mỗi 5 s in: `open=<n>/<N> events=<n> p50=<ms> p95=<ms>`
- Kết thúc in tổng kết 1 dòng JSON: `{connections, opened, events, p50, p95, closeCodes:{...}}`
- Exit code 0 nếu `opened === N`, ngược lại 1
- Dùng `ws` (đã có trong `apps/api/package.json`)

**Nghiệm thu**
```powershell
$env:QA_WS_TOKEN='<access token User B>'; $env:QA_CONN='20'
pnpm --filter @flowboard/api run qa:ws-burst
# kỳ vọng: open=20/20, events tăng khi User A thao tác, không crash
```
- [ ] Không log token
- [ ] Ctrl+C dừng sạch, không treo process

**Commit**: `test(api): add WebSocket burst harness for PBI-048`

---

### T4 — Playwright config đa trình duyệt

**Mục tiêu**: Config riêng cho PBI-048, 5 project, **không** đụng `playwright.config.ts` gốc, **không** start backend.

**File được phép**
- `apps/web/e2e/notifications.playwright.config.ts` (mới)

**Không được làm**
- Không sửa `apps/web/playwright.config.ts`
- Không khai báo `webServer` (theo tiền lệ `comments-harness.playwright.config.ts`)
- Không `channel: 'chrome'` (dùng `devices` để chạy đúng engine)

**Hợp đồng**
- `testDir: '.'`, `testMatch: 'notifications.*.spec.ts'`, `workers: 1`, `fullyParallel: false`
- `baseURL` lấy từ `process.env.QA_BASE_URL ?? 'http://127.0.0.1:4178'`
- `outputDir: '../node_modules/.cache/qa-pbi048-playwright'`
- Reporter: `list` + `html` vào `node_modules/.cache` (không commit)
- Projects: `chromium`, `firefox`, `webkit`, `mobile-chromium` (Pixel 7), `mobile-webkit` (iPhone 13)
- `trace/screenshot/video: 'retain-on-failure'`
- Đầu file có comment 5 dòng: "FE do người chạy dựng; không start backend; xem docs/qa-pbi-048-perf-crossbrowser.md"

**Nghiệm thu**
```powershell
pnpm --filter web exec playwright test -c e2e/notifications.playwright.config.ts --list
# kỳ vọng: liệt kê 5 project, không lỗi config
```
- [ ] `pnpm --filter web typecheck` pass
- [ ] Chạy `playwright test -c playwright.config.ts` (bộ cũ) **không bị ảnh hưởng**

**Commit**: `test(web): add multi-browser Playwright config for PBI-048`

---

### T5 — Spec UI (mock mode, không cần backend)

**Mục tiêu**: Kiểm tra badge, popover, a11y, responsive trên 5 project — chạy được khi **không có API**.

**File được phép**
- `apps/web/e2e/notifications-ui.spec.ts` (mới)
- `apps/web/e2e/notifications.fixtures.ts` (mới, nếu cần helper)

**Không được làm**
- Không `page.route` để giả lập **realtime** (đó là việc của T6)
- Không sửa component để thêm `data-testid` (dùng role/label hiện có)
- Không hardcode `?data=mock` sai chỗ: mock mode chỉ hoạt động trên **dev server**

**Hợp đồng**
- Mọi test `page.goto('/?data=mock')`
- Assert bằng accessibility: `getByRole('button', { name: /Thông báo/ })`, `getByRole('dialog', { name: 'Hộp thông báo' })`
- Case tối thiểu:
  1. Badge ẩn khi `unreadCount = 0`, hiện `3`, hiện `99+` khi 150
  2. Mở popover → thấy tối đa 10 item, có "Xem tất cả thông báo"
  3. `Esc` đóng, click outside đóng
  4. `aria-expanded` đổi `false` ↔ `true`
  5. `/notifications?data=mock`: 3 filter, mark-all, loadMore
  6. Viewport 375×667 và 320×568: popover không tràn (so `boundingBox().x + width <= viewport.width`)
  7. Click item → URL có `cardId=`

**Nghiệm thu**
```powershell
pnpm --filter web dev -- --port 4178 --strictPort
pnpm --filter web exec playwright test -c e2e/notifications.playwright.config.ts notifications-ui
# kỳ vọng: pass trên 5 project
```
- [ ] Không có `test.skip` / `test.fixme` nào không kèm lý do
- [ ] Chạy lại 2 lần liên tiếp đều pass (không flaky)

**Commit**: `test(web): add notification bell UI specs across browsers`

---

### T6 — Spec realtime (real backend)

**Mục tiêu**: Kiểm tra 1 socket/tab, đếm request, đồng bộ read-all giữa 2 trình duyệt, điều hướng tới card — trên backend thật.

**File được phép**
- `apps/web/e2e/notifications-realtime.spec.ts` (mới)
- `apps/web/e2e/notifications-realtime.fixture.ts` (mới, nếu cần)

**Không được làm**
- Không stub `page.route` cho `/api/**` hay WS
- Không bypass login bằng cách set `localStorage` giả (khác với spec mock cũ) — phải dùng phiên thật qua `storageState`
- Không ghi credential vào repo; đọc từ `process.env.QA_STORAGE_STATE` (đường dẫn tới file state do người chạy tạo)

**Hợp đồng**
- Điều kiện: API :3001 + preview :4178 + seed T2 đã chạy; người chạy tạo `storageState` bằng login thủ công một lần
- Nếu thiếu `QA_STORAGE_STATE` → `test.skip` **kèm lý do rõ** (đây là ngoại lệ duy nhất được skip)
- Case tối thiểu:
  1. `page.on('websocket')` → sau khi đi `/` → `/boards/:id` → `/profile` → `/notifications` vẫn **đúng 1** URL `/ws`
  2. `page.on('request')` → `unread-count` gọi **đúng 1 lần** mỗi lần mount bell (không polling trong 10 s)
  3. Hai context cùng user: context A bấm "Đã đọc tất cả" → badge context B về 0 trong < 2 s
  4. Mở popover → danh sách khớp seed, tối đa 10 item
  5. Click item → URL `/boards/<id>?cardId=<id>`
- Ghi chú trong file: spec này **không** dùng trong CI mặc định

**Nghiệm thu**
```powershell
$env:QA_STORAGE_STATE='C:\...\node_modules\.cache\qa-pbi048\state.json'
pnpm --filter web exec playwright test -c e2e/notifications.playwright.config.ts notifications-realtime
```
- [ ] Pass trên `chromium`; chạy thêm `firefox`, `webkit` ghi kết quả vào report
- [ ] Không có assert nào phụ thuộc thời gian cố định kiểu `waitForTimeout(2000)` (dùng `expect.poll` / `waitForResponse`)

**Commit**: `test(web): add realtime notification specs for PBI-048`

---

### T7 — Fix loop 4401 (chỉ làm khi được duyệt)

**Mục tiêu**: Khi WS đóng `4401/4001`, gọi refresh token **một lần** rồi reconnect **một lần**; không loop 1 s/lần.

**File được phép**
- `apps/web/src/features/notifications/hooks/useNotificationSocket.ts`
- `apps/web/src/shared/services/websocket.ts` (chỉ phần wire `onAuthFailure`)
- `apps/web/src/features/notifications/hooks/useNotificationSocket.test.ts` (mới)

**Không được làm**
- Không đổi hành vi 4403 (vẫn không reconnect)
- Không thêm thư viện
- Không sửa test có sẵn

**Hợp đồng hành vi**
- `4401` → gọi refresh (dùng `refreshAccessToken` đã có trong `api.ts` hoặc đường tương đương đã tồn tại; **không** tự viết fetch mới nếu đã có) → thành công: `connect()` **1 lần**; thất bại: logout/không reconnect
- `connection:reconnected` vẫn phải bắn đúng 1 lần để bù dữ liệu
- Timer phải được clear khi unmount
- Không reconnect quá 1 lần cho cùng một lần hết hạn

**Nghiệm thu**
```powershell
pnpm --filter web test          # test mới fail trước fix, pass sau fix
pnpm --filter web typecheck
pnpm --filter web lint
```
- [ ] Test mới chứng minh: `4401` → refresh 1 lần → `connect` 1 lần
- [ ] Test mới chứng minh: unmount → không còn timer
- [ ] Thủ công B5 (kịch bản đo): ≤ 2 reconnect / 10 s, có đúng 1 request `/api/auth/refresh`
- [ ] Không đổi 7 warning lint hiện có

**Commit**: `fix(web): refresh access token before WebSocket reconnect`

---

### T8 — Điền kết quả & log bug

**Mục tiêu**: Chuyển số đo thực tế vào tài liệu QA, tạo bug issue.

**File được phép**
- `docs/qa-pbi-048-perf-crossbrowser.md` (chỉ mục 11)
- `docs/qa-pbi-048-bugs.md` (mới, nếu tách riêng bug log)

**Không được làm**
- Không sửa ngưỡng T1–T12 để "cho pass"
- Không dán token/cookie/email thật vào tài liệu
- Không commit trace/screenshot nặng (để trong `node_modules/.cache`)

**Nghiệm thu**
- [ ] Bảng 11.2 điền đủ median/p95 cho 8 case trọng tâm
- [ ] Mỗi Fail có bug theo mẫu 11.3, kèm số lần tái hiện
- [ ] Có kết luận Pass/Fail tổng và danh sách rủi ro còn lại

**Commit**: `docs: record PBI-048 performance and cross-browser results`

---

## 5. Prompt copy-paste

### Prompt chung (dán trước mọi task)

```text
Bạn là kỹ sư trong repo FlowBoard (pnpm monorepo: apps/api Fastify+Postgres+Drizzle, apps/web React+TS+Vite).

Ràng buộc bắt buộc:
- Đọc AGENTS.md và tuân thủ.
- Trình Implementation Plan trước khi sửa bất kỳ file nào; chỉ sửa trong danh sách file được phép của task.
- KHÔNG đọc/in .env, token, mật khẩu, DATABASE_URL, dữ liệu thật.
- KHÔNG sửa test hiện có, không test.skip/it.fails để che lỗi.
- KHÔNG bịa endpoint: chỉ dùng endpoint tìm thấy bằng grep trong apps/api/src/**/routes.ts.
- Làm trên nhánh riêng, không đụng main. Commit theo feat:/fix:/test:/docs:.
- Nếu không chắc điều gì, DỪNG và hỏi, không đoán.

Kết thúc phiên, báo cáo: file đã đổi, lệnh đã chạy, output thật, rủi ro còn lại.
```

### Prompt T1
```text
Task: thêm preview.proxy cho apps/web/vite.config.ts để `vite preview` phục vụ /api và /ws như dev.

Chỉ sửa apps/web/vite.config.ts, chỉ thêm block preview (port 4178, proxy '/api' → http://localhost:3001, '/ws' → ws://localhost:3001 với ws: true). Không đổi server.proxy, envDir, plugin.

Nghiệm thu: `pnpm --filter web build` pass; `vite preview --port 4178` rồi gọi /api/notifications/unread-count phải trả 401 (đã tới API) chứ không phải 404.
```

### Prompt T2
```text
Task: tạo apps/api/scripts/seed-pbi048-qa.ts — seed idempotent cho QA PBI-048.

Dữ liệu: 1 workspace, 1 board "QA048 Load Test", 5 list, 300 card (60/list, 20% có dueDate), 120 notification cho User B (60 unread + 60 read, đủ 5 type), 1 card có 10 comment liên tiếp.

Bắt buộc:
- Dùng requireIsolatedDatabase(process.env, 'local') từ src/db/safety.ts. Không tự đọc DATABASE_URL.
- Drizzle + Pool theo mẫu apps/api/scripts/seed-view-types.ts, có guard `if (process.argv[1]?.endsWith('seed-pbi048-qa.ts'))`.
- Idempotent: chạy 2 lần không nhân đôi. In seedVersion + counts ra stdout.
- Không log connection string/email/password.
- Thêm file vào include của apps/api/tsconfig.scripts.json và script "seed:pbi048:qa" vào apps/api/package.json theo đúng pattern các script test:*:local hiện có.

Nghiệm thu: chạy 2 lần cho cùng seedVersion; chạy với DB không phải flowboard_local* phải throw và không ghi gì.
```

### Prompt T3
```text
Task: tạo apps/api/scripts/qa-ws-burst.ts — harness mở N kết nối WebSocket tới /ws cho User B và đo notification:new.

Hợp đồng: env QA_WS_TOKEN (bắt buộc), QA_WS_BASE (mặc định ws://127.0.0.1:3001/ws), QA_CONN (mặc định 20), QA_DURATION_MS (mặc định 60000). Mỗi kết nối clientId=qa-<i>. Mỗi 5s in open/events/p50/p95; cuối in 1 dòng JSON tổng kết. Exit 0 nếu opened === N.

Bắt buộc: dùng package `ws` đã có; KHÔNG in token; KHÔNG ghi file vào repo; Ctrl+C thoát sạch. Thêm vào tsconfig.scripts.json và script "qa:ws-burst" trong apps/api/package.json theo pattern hiện có.
```

### Prompt T4
```text
Task: tạo apps/web/e2e/notifications.playwright.config.ts.

Yêu cầu: testDir '.', testMatch 'notifications.*.spec.ts', workers 1, fullyParallel false, baseURL từ process.env.QA_BASE_URL ?? 'http://127.0.0.1:4178', outputDir '../node_modules/.cache/qa-pbi048-playwright', reporter list + html vào node_modules/.cache, 5 projects (chromium, firefox, webkit, Pixel 7, iPhone 13), trace/screenshot/video retain-on-failure.

KHÔNG khai báo webServer (theo mẫu e2e/comments-harness.playwright.config.ts), KHÔNG sửa playwright.config.ts, KHÔNG dùng channel: 'chrome'.

Nghiệm thu: `playwright test -c e2e/notifications.playwright.config.ts --list` liệt kê đúng 5 project; typecheck pass; bộ e2e cũ không bị ảnh hưởng.
```

### Prompt T5
```text
Task: tạo apps/web/e2e/notifications-ui.spec.ts — spec UI cho chuông thông báo, chạy ở mock mode (?data=mock) trên 5 project của notifications.playwright.config.ts.

Case: badge 0/3/99+; mở popover thấy tối đa 10 item + "Xem tất cả thông báo"; Esc và click-outside đóng; aria-expanded đổi đúng; /notifications có 3 filter + mark-all + loadMore; viewport 375x667 và 320x568 không tràn; click item → URL có cardId.

Ràng buộc: dùng getByRole/getByLabel hiện có, KHÔNG thêm data-testid vào component, KHÔNG page.route cho realtime, KHÔNG test.skip không lý do. Chạy 2 lần liên tiếp phải pass (không flaky).

Nghiệm thu: chạy `pnpm --filter web dev -- --port 4178 --strictPort` rồi `playwright test -c e2e/notifications.playwright.config.ts notifications-ui`.
```

### Prompt T6
```text
Task: tạo apps/web/e2e/notifications-realtime.spec.ts — spec realtime trên backend thật.

Điều kiện: API :3001 + preview :4178 + seed đã chạy; phiên đăng nhập lấy từ process.env.QA_STORAGE_STATE (file storageState do người chạy tạo). Thiếu biến này thì test.skip kèm lý do rõ — đây là ngoại lệ duy nhất được skip.

Case: đúng 1 websocket /ws khi đi qua 4 route; unread-count gọi đúng 1 lần mỗi lần mount và không polling trong 10s; 2 context cùng user, read-all ở context A → badge context B về 0 trong <2s; popover khớp seed tối đa 10 item; click item → /boards/<id>?cardId=<id>.

Ràng buộc: KHÔNG stub page.route cho /api/** hay WS; KHÔNG set localStorage giả để bypass login; KHÔNG waitForTimeout cố định (dùng expect.poll/waitForResponse).
```

### Prompt T7 (chỉ khi được duyệt)
```text
Task: fix loop reconnect khi WS đóng 4401/4001.

Hiện trạng: useNotificationSocket.ts chỉ setTimeout(connect, 1000) với token cũ; wsService.setAuthFailureCallback không được wire; HTTP đã có refresh ở api.ts.

Yêu cầu: 4401 → refresh token đúng 1 lần → reconnect đúng 1 lần; thất bại thì không reconnect. 4403 giữ nguyên (không reconnect). Clear timer khi unmount. Không thêm thư viện, không sửa test có sẵn.

Bắt buộc có test mới useNotificationSocket.test.ts chứng minh: refresh 1 lần + connect 1 lần; unmount không còn timer. Test phải fail trước fix và pass sau fix.

Nghiệm thu: pnpm --filter web test / typecheck / lint đều ổn, không tăng warning.
```

## 6. Checklist review cho người duyệt

Trước khi merge bất kỳ task nào:

- [ ] Diff chỉ chạm file trong "File được phép"
- [ ] Không có `.env`, token, email, connection string trong diff/log
- [ ] Không có `test.skip` / `it.fails` / `expect.soft` mới (trừ ngoại lệ T6 có lý do)
- [ ] Không sửa test/component để làm test dễ pass
- [ ] Lệnh nghiệm thu đã chạy thật, output dán trong PR
- [ ] Không bịa endpoint/schema — mọi endpoint đều grep được trong `apps/api/src`
- [ ] Task T2/T3 dùng guard `requireIsolatedDatabase` và không log giá trị nhạy cảm
- [ ] Task T5/T6 không dùng `waitForTimeout` cố định
- [ ] Commit message đúng quy ước, nhánh không phải `main`

## 7. Definition of Done toàn bộ

- [ ] T1–T4 merged, `pnpm --filter web test` + `typecheck` + `lint` xanh
- [ ] T5 pass 5 project, chạy lặp không flaky
- [ ] T6 pass ít nhất `chromium`, kết quả 3 engine được ghi lại
- [ ] T2 seed tái lập được: cùng seedVersion trên máy khác
- [ ] T3 đo được fan-out 20 kết nối, không rò token
- [ ] T7 (nếu duyệt) có test đỏ→xanh, B5 ≤ 2 reconnect / 10 s
- [ ] T8 điền đủ mục 11 + bug log
- [ ] Kịch bản đo `docs/qa-pbi-048-perf-crossbrowser.md` chạy được từ đầu đến cuối **chỉ bằng tài liệu**, không cần hỏi thêm
