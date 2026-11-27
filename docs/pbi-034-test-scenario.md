# PBI-034 — Kịch bản kiểm thử & giao việc cho AI

Bổ sung cho `docs/pbi-034-work-analysis.md`. Tài liệu này là **kịch bản chạy được**, không phải phân tích.

---

## 0. Phạm vi & ranh giới

| Trong phạm vi (Thuật) | Ngoài phạm vi |
|---|---|
| Lỗi FE Critical/High | Index DB, connection pool, k6 (Tâm) |
| Đa trình duyệt 4 engine | RLS Supabase (Tâm) |
| Responsive component rủi ro | Rà soát XSS/Markdown (Uyên) |
| Token & biến môi trường FE | Bảo mật BE, rate limit (Thắng) |
| Realtime + chuông thông báo | README, báo cáo tổng kết (Khang) |

**Môi trường**: Staging (`flowboard-staging.vercel.app` + `flowboard-api-staging.onrender.com`) cho cross-browser; local cho kiểm tra token/bundle.
**Warm-up bắt buộc**: Render free tier ngủ — gọi `/health` 2 lần cách nhau 30 s trước khi test, nếu không sẽ thấy 502/timeout giả.

---

## 1. Kịch bản A — Smoke luồng chính (chạy trước mọi thứ)

| ID | Bước | Kỳ vọng | Bằng chứng |
|---|---|---|---|
| A01 | Mở Staging, đăng nhập User B | Vào Workspace, không lỗi console đỏ | ảnh + console |
| A02 | F5 sau khi đăng nhập | Vẫn đăng nhập (refresh cookie OK) | ảnh |
| A03 | Mở board 50 thẻ, chuyển Kanban → Table → List → Calendar | 4 view render, không trắng, không lỗi | ảnh 4 view |
| A04 | Kéo 1 thẻ sang list khác, F5 | Thứ tự giữ nguyên | ảnh trước/sau |
| A05 | Mở Card Detail: đổi tên, gán người, gắn nhãn, đặt due date, checklist | Lưu đúng, đóng/mở lại vẫn đúng | ảnh |
| A06 | Comment có `@mention` | Hiện đúng, có thông báo cho người được nhắc | ảnh |
| A07 | Upload 1 file < 10 MB, đặt làm ảnh bìa | Hiện cover ở Board/List view | ảnh |
| A08 | Chuông: mở popover, bấm "Xem tất cả" | Sang `/notifications`, danh sách đúng | ảnh |
| A09 | Tìm kiếm `Ctrl+K`, gõ không dấu | Ra kết quả đúng quyền, không có mục đã lưu trữ | ảnh |
| A10 | Đăng xuất | Về trang đăng nhập, không còn dữ liệu phiên | ảnh |

---

## 2. Kịch bản B — Đa trình duyệt

**Engine**: Chrome, Edge, Firefox, WebKit (Playwright). *Ghi rõ trong báo cáo: WebKit ≠ Safari thật.*

| ID | Luồng | Chrome | Edge | Firefox | WebKit |
|---|---|---|---|---|---|
| B01 | Đăng nhập + F5 giữ phiên | ☐ | ☐ | ☐ | ☐ |
| B02 | Kéo thả thẻ + F5 giữ thứ tự | ☐ | ☐ | ☐ | ☐ |
| B03 | Realtime 2 tab (kéo thẻ ở tab 1 → tab 2 đổi) | ☐ | ☐ | ☐ | ☐ |
| B04 | Chuông: badge nhảy, popover, "Đã đọc tất cả" | ☐ | ☐ | ☐ | ☐ |
| B05 | Popover: `backdrop-blur`, bo góc, bóng, vị trí | ☐ | ☐ | ☐ | ☐ |
| B06 | Click thông báo → mở đúng thẻ | ☐ | ☐ | ☐ | ☐ |
| B07 | Upload ảnh + xem trước | ☐ | ☐ | ☐ | ☐ |
| B08 | Markdown comment (in đậm, code, link) render đúng | ☐ | ☐ | ☐ | ☐ |
| B09 | Tìm kiếm `Ctrl+K` / phím `/` | ☐ | ☐ | ☐ | ☐ |
| B10 | Calendar view render lưới tháng | ☐ | ☐ | ☐ | ☐ |

**Rủi ro CSS cần soi kỹ**: `backdrop-blur-xl`, `animate-scaleIn`, `animate-fadeIn`, `min-w-[1rem]`, biến `--clr-*`, `:focus-visible`.

---

## 3. Kịch bản C — Responsive

Breakpoint thật trong code là Tailwind `sm: 640px` (ví dụ `w-80 sm:w-96`, `flex-col sm:flex-row`) → **phải test cả 639 và 640**, không chỉ 360/1440.

| ID | Viewport | Màn hình | Kỳ vọng |
|---|---|---|---|
| C01 | 320×568 | Đăng nhập | Không tràn ngang, nút bấm được |
| C02 | 360×640 | Workspace + board | Header không vỡ, thẻ đọc được |
| C03 | 375×667 | Popover chuông | `x + width <= 375`, không tràn phải |
| C04 | 390×844 | `/notifications` | Filter tab không xuống dòng xấu, loadMore bấm được |
| C05 | 639×800 | Header + popover | Trạng thái "dưới sm" |
| C06 | 640×800 | Header + popover | Trạng thái "từ sm trở lên" — kiểm tra nhảy layout |
| C07 | 768×1024 | Table view | Cột không bị bóp, scroll ngang có kiểm soát |
| C08 | 1440×900 | Toàn bộ | Không khoảng trắng thừa, container căn đúng |
| C09 | 1440, zoom 200 % | Popover + modal | Không mất nút, không chồng chữ |

**Cách đo nhanh trong Console** (thay cho cảm nhận):
```js
const el = document.querySelector('[role="dialog"]')
const r = el.getBoundingClientRect()
console.log({ left: r.left, right: r.right, width: r.width, vw: innerWidth, overflow: r.right > innerWidth })
```

---

## 4. Kịch bản D — Light/Dark

| ID | Bước | Kỳ vọng |
|---|---|---|
| D01 | Toggle theme ở trang chính | Chuyển ngay, không nháy trắng |
| D02 | F5 sau khi đổi theme | Giữ theme (localStorage `fb-theme`) |
| D03 | Soi 6 bề mặt: header, board, card, modal, popover, toast | Không phần tử nào sai màu |
| D04 | Đo contrast chữ mờ (`--clr-text-muted`) trên nền `--clr-surface-*` | ≥ 4.5:1 cho chữ thường |

---

## 5. Kịch bản E — Token & biến môi trường FE (giao thoa PBI-037)

| ID | Việc | Cách làm | Kỳ vọng / cách ghi |
|---|---|---|---|
| E01 | Token lưu ở đâu | Sau đăng nhập: DevTools → Application → Local Storage | Ghi nhận: key `flowboard-auth-storage-v2` **có chứa `token`** → finding (XSS đọc được) |
| E02 | Logout có xoá sạch | Đăng xuất → kiểm lại localStorage/sessionStorage | Không còn token; nếu còn → High |
| E03 | Token có bị log | Console filter `token`, `Authorization` | Không có log token; nếu có → High |
| E04 | Token trong URL WS | Network → WS → URL | `?token=` xuất hiện → finding Medium (ghi rõ BE đã chấp nhận) |
| E05 | Secret lọt bundle | `pnpm --filter web build` rồi grep `dist/assets/*.js` | Không có `JWT_SECRET`, `DATABASE_URL`, `EMAIL_PAYLOAD_KEY`, `SUPABASE` |
| E06 | `VITE_API_URL` Prod | DevTools Prod → Network → request đăng nhập | Host phải là `*.onrender.com`, không phải `*.vercel.app` |
| E07 | Thiếu biến thì sao | Build local **không** set `VITE_API_URL` → chạy preview | Request đi relative `/api` → trả HTML → lỗi parse. Ghi rõ đây là hệ quả nếu Prod thiếu biến |
| E08 | Refresh token | Chờ/ép 401 (xoá token trong memory qua DevTools, hoặc chờ 15 phút) | Refresh **1 lần**, request retry đúng 1 lần, không loop |
| E09 | WS khi token hết hạn | Ép `4401` (API dev `AUTH_ACCESS_TTL_SECONDS=90`, chờ) | **Dự kiến FAIL**: reconnect ~1 s/lần với token cũ, không gọi `/api/auth/refresh` → High |
| E10 | Cookie refresh Prod | Application → Cookies | `HttpOnly`, `Secure`, `SameSite=None` |

> E01/E04/E09 là **finding đã biết từ code**, không phải giả thuyết. Ghi vào báo cáo PBI-037, không tự sửa trước Code Freeze nếu chưa được duyệt.

---

## 6. Kịch bản F — Realtime & thông báo

| ID | Bước | Kỳ vọng |
|---|---|---|
| F01 | 2 tab cùng user; tab A kéo thẻ | Tab B cập nhật < 1 s |
| F02 | Tab A bấm "Đã đọc tất cả" | Tab B badge về 0 |
| F03 | Đi `/` → `/boards/:id` → `/profile` → `/notifications` | Network chỉ có **1** kết nối `/ws` |
| F04 | Đứng yên 2 phút | Không có request `unread-count` lặp lại |
| F05 | Offline 5 s rồi Online | Tự nối lại, badge bù đúng, không mất thông báo |
| F06 | Burst 20 thông báo liên tiếp | Badge đúng số cuối, không nhảy lùi, không trùng item |

---

## 7. Bảng tổng hợp kết quả

| Nhóm | Tổng case | Pass | Fail | Bug ID | Ghi chú |
|---|---|---|---|---|---|
| A. Smoke | 10 | 0 | 0 | — | Chưa chạy thực địa trên Staging (thiếu phiên User B; giữ nguyên ranh giới không tự ý chạm Prod/DB thật) |
| B. Đa trình duyệt | 10 × 4 | 4 (B10 × 4 engine) | 0 | BUG-FE-01 (`lang="en"`), BUG-FE-06 (animations) | Đã fix & chạy pass 5/5 project Playwright (`chrome`, `edge`, `firefox`, `webkit`, `mobile-chrome` — chạy 2 lần liên tiếp không flaky) trên chế độ mock cho B10/responsive/theme; B01–B09 trên Staging cần test thủ công với phiên User B |
| C. Responsive | 9 | 8 (C01–C08) | 0 | BUG-FE-04 (`NotificationPopover` tràn tại 320–640px) | Đã fix & verify C01–C08 trên 5 project Playwright (320, 360, 375, 390, 639, 640, 768, 1440); C09 (zoom 200%) cần verify thủ công bổ sung |
| D. Light/Dark | 4 | 4 | 0 | BUG-FE-05 (contrast Light mode) | Đã fix màu cứng sang CSS token đạt ≥ 4.5:1 (`--clr-link`, `--clr-due-*`, `--clr-accent-soft-*`); verify D01–D03 trên 5 project Playwright + đo tỷ lệ tương phản bằng script |
| E. Token/env | 10 | 7 | 0 | E01 (`localStorage`), E04 (WS `?token=`), E09 (WS `4401`) | E05 sạch secret trong `dist/assets/*.js`; đã fix E09 ở `useNotificationSocket.ts` + `notificationApi.ts` + test unit; E01/E04 giữ nguyên làm finding PBI-037 theo chỉ dẫn; E06/E10 cần kiểm tra trên Staging/Prod |
| F. Realtime | 6 | 2 (unit F05, E09) | 0 | BUG-FE-03 (`useBoardSocket` re-sync) | Đã fix `useBoardSocket` re-sync `fetchBoardListsById` khi reconnect (kèm test unit); F01–F04, F06 cần test 2 tab trên Staging |

> **Kết quả hồi quy sau sửa (HEAD `fix/pbi-034`)**:
> - `pnpm --filter web test`: **91/91 file pass, 1040/1040 test pass** (223.81s; tăng +2 file / +5 test mới)
> - `pnpm --filter @flowboard/api test`: **76 pass / 12 skip** (1025 pass / 129 skip, 400.53s)
> - `pnpm --filter web typecheck`, `pnpm --filter web lint` (0 error, 7 warning cũ), `pnpm --filter web build`: **pass**
> - `pnpm --filter web exec playwright test --config=e2e/pbi034-responsive.playwright.config.ts`: **5/5 project pass** (chạy 2 lần: 1.6m và 1.5m)

---

## 8. Giao việc cho AI — 6 task card

> Mỗi task = 1 phiên. AI **phải trình plan trước khi sửa file**, và **phải dẫn chứng bằng output lệnh thật**.

### AI-01 — Chạy baseline & thu bằng chứng
- **Được làm**: chạy `pnpm --filter web test`, `pnpm --filter @flowboard/api test`, `typecheck`, `lint`, `build`; lưu log.
- **Không được**: sửa file, sửa test, đổi config.
- **Nghiệm thu**: báo cáo đúng số file/test pass, thời lượng, danh sách warning. Không được viết "all pass" mà không dán số.

### AI-02 — Audit tĩnh token & env
- **Được làm**: grep/đọc source, đọc `dist` sau build, liệt kê key localStorage/sessionStorage.
- **Không được**: đọc `.env`, in giá trị token/`DATABASE_URL`, sửa code.
- **Nghiệm thu**: bảng `vị trí | phát hiện | mức | đề xuất`, mỗi dòng có `file:line`.

### AI-03 — Sinh spec Playwright responsive + cross-browser
- **Được làm**: tạo `apps/web/e2e/pbi034-*.spec.ts` + config riêng theo mẫu `comments-harness.playwright.config.ts`.
- **Không được**: sửa component để thêm `data-testid`; sửa `playwright.config.ts` gốc; dùng `waitForTimeout` cố định.
- **Nghiệm thu**: chạy được 5 project, `--list` đúng, không flaky khi chạy 2 lần.

### AI-04 — Tái hiện lỗi từ Issue (read-only)
- **Được làm**: viết script/spec tái hiện đúng steps trong Issue, quay video/trace.
- **Không được**: sửa source để "dễ tái hiện"; kết luận mức độ lỗi.
- **Nghiệm thu**: tái hiện được ≥ 4/5 lần, có trace; nếu không tái hiện → báo "không tái hiện", không được bịa.

### AI-05 — Fix + test hồi quy (chỉ sau khi người duyệt mức lỗi)
- **Được làm**: sửa source trong phạm vi Issue, thêm **test mới**.
- **Không được**: sửa assertion test cũ, `skip`/`only`/`it.fails`, nới timeout, sửa nhiều lỗi trong 1 PR.
- **Nghiệm thu**: test mới **đỏ trước – xanh sau**; full suite vẫn xanh; diff chỉ chạm file liên quan.

### AI-06 — Tổng hợp báo cáo
- **Được làm**: điền bảng mục 7 từ log/trace thật, viết bug theo mẫu.
- **Không được**: tự suy ra số liệu, đổi ngưỡng cho pass, bỏ case Fail.
- **Nghiệm thu**: mọi con số truy vết được về 1 lệnh hoặc 1 ảnh cụ thể.

**Prompt chung** (dán trước mỗi task):
```text
Repo FlowBoard (pnpm monorepo). Đọc AGENTS.md và tuân thủ.
Trình Implementation Plan trước khi sửa file. Chỉ sửa file trong phạm vi task.
KHÔNG đọc/in .env, token, mật khẩu, DATABASE_URL. KHÔNG sửa test để pass.
KHÔNG kết luận "pass" nếu không có output lệnh thật.
Nếu không chắc → dừng và hỏi. Kết thúc: file đã đổi, lệnh đã chạy, output, rủi ro.
```

---

## 9. AI được làm gì / không được làm gì

| Việc | AI | Người | Ghi chú |
|---|---|---|---|
| Chạy test/lint/build, thu log | ✅ làm | đọc lại | Deterministic, an toàn |
| Audit tĩnh (grep, đọc source) | ✅ làm | xác nhận | AI hay báo dương tính giả → phải có `file:line` |
| Viết spec Playwright | ✅ làm | review | Không cho AI tự thêm testid vào component |
| Tái hiện lỗi | ✅ làm | xác nhận | Phải có trace/video |
| **Quyết định mức Critical/High** | ❌ | **chỉ người** | AI không biết tác động nghiệp vụ |
| Sửa lỗi Critical/High | ⚠️ đề xuất PR | **review + duyệt** | Bắt buộc test đỏ→xanh |
| **Sửa test để pass** | ❌ cấm | — | Kể cả "chỉnh timeout" |
| Kết luận "0 lỗi Critical/High" | ❌ | **chỉ người ký** | Trách nhiệm phát hành |
| Chạy trên Prod / DB thật | ❌ cấm | người làm | Rủi ro dữ liệu |
| Đọc `.env`, in secret | ❌ cấm | — | |

---

## 10. Có nên để AI check lỗi?

**Nên — nhưng phân vai rõ.** Câu chốt:

> AI là **người tìm và chứng minh**, không phải **người phán quyết**.

**Nên giao AI (lợi rõ rệt):**
1. Chạy lặp 4 engine × 10 luồng — người làm rất mất thời gian, AI chạy Playwright ổn định hơn.
2. Audit tĩnh token/env/bundle — grep chính xác hơn mắt người, không bỏ sót key.
3. Tái hiện lỗi theo steps — tạo trace/video tự động.
4. Tổng hợp log → bảng — giảm sai số chép tay.

**Không nên giao AI (rủi ro cao):**
1. Chấm mức Critical/High — AI không biết user impact, dễ đánh giá thấp lỗi bảo mật.
2. Tự sửa test — đây là "xanh giả", phá giá trị hồi quy.
3. Ký kết luận phát hành.
4. Chạm Prod/DB thật.

**Chọn công cụ**: cần agent **có quyền chạy lệnh trong repo** (như phiên này) — vì bằng chứng phải là output thật. Chatbot chỉ đọc file dán vào thì **không đủ** để check lỗi, chỉ dùng để review code.

**Mô hình 2 lớp nếu muốn chắc**: AI #1 sinh spec + fix → AI #2 (phiên riêng) review diff và cố tình tìm cách "test vẫn xanh dù bug còn". Người duyệt cuối. Chi phí thấp, giảm mạnh rủi ro AI tự duyệt mình.

**Dấu hiệu AI đang làm sai (dừng ngay):**
- Báo "pass" mà không có số test cụ thể
- Sửa `expect`/`timeout`/`skip` trong diff
- Sửa nhiều lỗi không liên quan trong 1 PR
- Không tái hiện được nhưng vẫn nhận là đã sửa
- Đề xuất đọc `.env` hoặc chạy trên Staging/Prod để "kiểm tra nhanh"

---

## 11. Definition of Done

- [ ] A01–A10 pass (hoặc bug đã log)
- [ ] B01–B10 pass trên ≥ 3/4 engine; engine fail có bug
- [ ] C01–C09 không tràn/vỡ
- [ ] D01–D04 đúng theme, contrast ≥ 4.5:1
- [ ] E01–E10 có kết luận từng mục, finding ghi rõ mức
- [ ] F01–F06 pass; F05/F06 có số đo
- [ ] Bảng mục 7 điền đủ, không ô trống
- [ ] Mọi bug có Issue + bước tái hiện + bằng chứng
- [ ] Không có test nào bị sửa để pass
