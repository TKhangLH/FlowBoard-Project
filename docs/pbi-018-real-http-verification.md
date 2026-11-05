# FE018: chuẩn bị kiểm thử UI → HTTP thật

## Trạng thái và điều kiện an toàn (lượt chuẩn bị trước)

Chưa có bằng chứng tích hợp thật. Các probe không xác thực tới
`http://localhost:3001/health`, `http://localhost:5173/` và
`http://127.0.0.1:4178/` đều nhận ECONNREFUSED trong lượt chuẩn bị trước.
Không khởi động BE, kết nối DB hiện hữu, đọc `.env` hoặc dữ liệu nghiệp vụ.
Sau đó đã mở riêng FE bằng Vite để kiểm tra trang harness: HTML HTTP 200;
BE health vẫn ECONNREFUSED. Đây không phải health thành công của FE–BE.

Vận hành cần cung cấp/xác nhận các thông tin **không bí mật** sau:

- Môi trường/DB riêng chỉ chứa dữ liệu tổng hợp; nguồn tạo môi trường và mã
  lượt chạy/fixture. Localhost, tên DB chứa “test”, health 200 hoặc checkbox
  trong harness không tự chứng minh DB an toàn. Không dùng DB chung chưa xác minh.
- FE origin và BE URL. Proxy dev hiện trỏ `/api` tới `http://localhost:3001`.
  BE phải cho phép chính xác FE origin; cookie refresh phải hợp domain, path,
  Secure/SameSite và giao thức. Health không kiểm tra schema hay dữ liệu DB.
- Các phiên thử nghiệm Member A, Member B, Observer và Admin do vận hành đăng
  nhập thông thường trong browser/profile riêng. Không gửi password, token,
  cookie hoặc storageState vào chat, repo, URL, screenshot hay báo cáo.
- UUID workspace/board/list/card do lượt kiểm thử sở hữu và bằng chứng quan hệ
  của chúng. Các tài khoản có board membership tương ứng. Có thể cung cấp một
  card riêng cho mỗi role. Không dùng ID demo, UUID tự đoán hoặc dữ liệu có sẵn
  không rõ chủ sở hữu.

Launcher PostgreSQL tạm [PBI-011](../apps/api/scripts/test-pbi011-local.ts)
kiểm tra data_directory và chỉ dọn thư mục tạm do nó tạo. Có thể tham khảo cơ
chế đó để vận hành cấp môi trường; chưa có launcher FE018 được chạy. Không chạy
script tạo user trên DB chung để thay thế việc cấp môi trường cô lập.

## Harness FE riêng, không sửa production store

[comments-real.html](../apps/web/e2e/comments-real.html) là entry dev riêng, không
được thêm vào build entry production. Nó dùng KanbanCard → Modal → CardComments
production và adapter/API client production. Không dùng setupMainApp, page.route,
route.fulfill, service worker giả lập, mock API hoặc role ghi đè từ query/cache.
Không mount các tính năng khác trong CardDetailsModal, để request nằm trong
phạm vi comments. Đây là kiểm thử component UI thật qua HTTP, chưa phải regression
toàn bộ luồng điều hướng Workspace → Board của ứng dụng chính.

Sau khi vận hành xác minh môi trường, mở
`http://127.0.0.1:4178/e2e/comments-real.html` trên FE dev cùng origin đã đăng nhập.
Nhập UUID fixture, xác nhận điều kiện rồi kết nối. Không có ID mặc định.
Harness đọc role từ GET boards thực và gọi GET comments thực để xác minh card
tồn tại, truy cập được. Hiện không có API đọc children để kiểm chứng độc lập
quan hệ card → list → board; vận hành phải xác nhận quan hệ từ hồ sơ tạo fixture.

Harness chỉ lưu UUID trong sessionStorage; không lưu role hoặc danh sách comments.
Sau F5 phải xác nhận/kết nối lại. Mỗi lần mở modal mount lại CardComments và GET
từ BE; cần quan sát response mới để chứng minh persistence, không dựa vào cache.
Đổi tài khoản thì tải lại harness và kết nối lại để lấy role BE mới.

## Các luồng cần thực hiện khi đủ điều kiện

Chỉ thao tác comments có prefix duy nhất như `FE018-<runId>-...`; ghi nhận ID
do POST trả về trong hồ sơ lượt chạy, không ghi header xác thực. Không sửa/xóa
comments ngoài tập ID lượt này tạo. Không xuất HAR/trace chứa thông tin đăng nhập.

| Luồng | Bằng chứng cần giữ (đã bỏ bí mật) |
| --- | --- |
| Tải | GET 200 qua proxy, data là mảng, thứ tự thời gian tăng dần, avatar/tên/thời gian |
| Gửi | POST 201, body chỉ content đã trim; ID/comment mới và một request khi nhấn lặp |
| Sửa/hủy sửa | Hủy không PATCH; Lưu PATCH 200; giữ createdAt, không nhãn “Đã chỉnh sửa” |
| Hủy xóa | Xóa mở “Xác nhận xóa”/“Hủy” ngay trong modal; Hủy không DELETE |
| Xác nhận xóa | DELETE 200, data.success=true; không còn ID trong GET tiếp theo |
| Đóng/mở | GET mới khi mở lại; nội dung đã lưu còn nguyên |
| F5 | GET mới từ BE sau reload; đối chiếu ID/nội dung, không đọc cache comments |
| Member | A chỉ thấy sửa/xóa của A, không thấy thao tác trên comment do B của lượt này tạo |
| Observer | GET 200; không textarea gửi, sửa, xóa hoặc xác nhận xóa |
| Admin UI | Chỉ thấy sửa/xóa comment của chính Admin; không mở moderation UI |
| Refresh | Với phiên thử nghiệm có access token hết hạn tự nhiên: 401 → POST refresh có cookie → retry thành công; không in token/cookie |
| Dọn | Chỉ tác giả xóa các ID lượt chạy sở hữu; GET xác minh đã dọn; giữ nguyên dữ liệu khác |

BE cho phép Admin xóa comments của người khác. Không viết kỳ vọng BE trả 403 cho
trường hợp đó. Mock hiện chỉ bao phủ luồng tác giả và không chứng minh quyền BE.

## Kiểm tra chuẩn bị có thể chạy khi BE chưa sẵn sàng

Từ apps/web, dùng các binary đã cài, không cài dependency:

```powershell
node node_modules/vitest/vitest.mjs run --config e2e/comments-real.vitest.config.ts
node node_modules/vitest/vitest.mjs run src/features/boards/comments src/api.test.ts --environment jsdom
```

[Test bootstrap harness](../apps/web/e2e/comments-real.test.ts) dùng transport
giả lập để kiểm tra guard, UUID, metadata role, card không tồn tại và đổi phiên.
Các test này **không phải kiểm thử HTTP/UI thật**. Những browser specs sẵn có
trong repo dùng response giả lập; không dùng chúng làm bằng chứng persist DB.

Hai lệnh Vitest trên không khởi động FE/BE. Browser smoke test phiên trống có
thể chạy với FE riêng mà không cần BE: chỉ kiểm tra chưa có request `/api/`
và chặn `data=mock`, không chạy các luồng comments tích hợp.

```powershell
# Terminal FE riêng; Vite hiện có envDir:false, không nạp .env.
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4178 --strictPort
# Terminal kiểm tra; không tự khởi động server, không lưu trace/video/ảnh.
node node_modules/@playwright/test/cli.js test --config e2e/comments-harness.playwright.config.ts
```

Không khởi động entrypoint BE mặc định vì entrypoint đó nạp cấu hình môi trường
hiện hữu. Dừng FE tạm do lượt kiểm tra tạo khi hoàn tất; không dừng dịch vụ khác.

## Kết quả chuẩn bị của lượt trước

- Kiểm tra tĩnh: proxy/route/auth/cookie source đã đối chiếu; typecheck và lint
  harness pass. Chưa kiểm chứng Origin/Set-Cookie thực tế vì BE không chạy.
- Test giả lập: 53 test FE comments/API hiện có và 8 test bootstrap harness pass.
- Browser chuẩn bị: hai ca phiên trống/mock guard pass qua FE HTTP thật, không
  request API nghiệp vụ và không chặn/giả response. Lần đầu ca mở trang timeout
  tại page.goto khi dev server khởi tạo; chạy lại trên FE đã sẵn sàng pass.
  Config Playwright mặc định từng treo ở teardown dev server; config riêng trên
  tái sử dụng FE và không sửa config mặc định của repo.
- Nghiệp vụ HTTP/UI với BE/DB: chưa chạy tất cả các luồng trong bảng; không tạo,
  sửa, xóa dữ liệu. Blocker: BE health chưa có, DB tổng hợp chưa được xác nhận,
  chưa có phiên thử nghiệm và hồ sơ fixture UUID/quyền phù hợp.

## Bàn giao sau rà soát toàn bộ working tree FE018

Đã rà cả staged, unstaged và file mới, không chỉ index. Trong lượt rà soát này
không probe, kết nối hoặc khởi động BE. Chỉ mở FE dev riêng để chạy browser guard,
rồi dừng đúng tiến trình FE tạm do lượt kiểm tra tạo. Không thao tác dữ liệu DB.

### Sửa phát hiện qua full suite

Lệnh Vitest mặc định ban đầu có 305 test pass, 20 test comments UI lỗi setup
`HTMLDialogElement is not defined`. Nguyên nhân: file test DOM FE018 thiếu khai
báo môi trường, nên chạy dưới Node mặc định; lệnh trước chỉ chạy nhóm comments
với `--environment jsdom` đã che thiếu sót cấu hình này.

Đã thêm duy nhất `// @vitest-environment jsdom` vào
[CardComments.test.tsx](../apps/web/src/features/boards/comments/CardComments.test.tsx),
giống các test DOM khác trong repo. Không đổi assertion, fixture, mock hay kỳ
vọng hành vi. Đây là sửa cấu hình môi trường test FE018, không phải đổi test để
che lỗi implementation. Chạy lại toàn bộ suite mặc định: 325/325 pass, 23 file.
Không phát hiện thêm lỗi implementation cần sửa trong lượt này.

### Kết quả từng lệnh

Các lệnh dưới chạy từ apps/web bằng dependency đã cài; không dùng pnpm để tránh
auto-install/toolchain resolution, không sửa dependency hoặc lockfile.

| Kiểm tra | Lệnh | Kết quả |
| --- | --- | --- |
| Toàn bộ test FE | `node node_modules/vitest/vitest.mjs run` | Exit 0; 325/325 test, 23/23 file pass sau sửa khai báo môi trường; không warning |
| Bootstrap harness, giả lập | `node node_modules/vitest/vitest.mjs run --config e2e/comments-real.vitest.config.ts` | Exit 0; 8/8 test, 1 file pass; không warning |
| Lint toàn FE | `node node_modules/oxlint/bin/oxlint` | Exit 0; 0 error, 2 warning có sẵn, chi tiết bên dưới |
| Typecheck FE | `node node_modules/typescript/bin/tsc -b --noEmit` | Exit 0; không warning/lỗi |
| Typecheck harness/config/test ngoài src | `node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --module ESNext --moduleResolution Bundler --target ES2023 --jsx react-jsx --skipLibCheck --types vite/client,node e2e/comments-real.tsx e2e/comments-real.fixture.ts e2e/comments-real.test.ts e2e/comments-harness.spec.ts e2e/comments-harness.playwright.config.ts e2e/comments-real.vitest.config.ts` | Exit 0; không warning/lỗi |
| Build production | `node node_modules/typescript/bin/tsc -b && node node_modules/vite/bin/vite.js build` (qua cmd) | Exit 0; 2230 modules; 3 warning import động; JS 490.37 kB, gzip 144.90 kB |
| Browser guard, FE HTTP thật | `node node_modules/@playwright/test/cli.js test --config e2e/comments-harness.playwright.config.ts` | Exit 0; 2/2 pass; có warning môi trường NO_COLOR/FORCE_COLOR, không lỗi assertion |
| Whitespace staged | `git diff --cached --check` từ root repo | Pass |
| Whitespace unstaged tracked | `git diff --check` từ root repo | Pass |
| Whitespace 8 file mới | `git -c core.autocrlf=false diff --no-index --check -- NUL <file>` cho từng file | Không lỗi whitespace; exit 1 của no-index là khác empty file, không phải lỗi kiểm tra. Chạy theo cấu hình Git mặc định phát 8 cảnh báo LF → CRLF |

Tool tích hợp tạo/chạy task từ chối đường dẫn workspace hiện tại trước khi tạo
file. Đã chạy lệnh build tương đương trực tiếp, không đổi workspace và không để
lại cấu hình task. Đây là giới hạn công cụ môi trường, không phải lỗi build FE.

### Warning và phạm vi

- Lint: `react(set-state-in-effect)` tại
  [CardChecklists.tsx:78](../apps/web/src/features/boards/checklists/CardChecklists.tsx#L78)
  và `react(immutability)` tại
  [BoardDragDrop.tsx:180](../apps/web/src/features/boards/dnd/BoardDragDrop.tsx#L180).
  Hai file không khác HEAD, thuộc phần có sẵn; không sửa ngoài FE018.
- Build: `INEFFECTIVE_DYNAMIC_IMPORT` cho board store và due-date API là hai
  mẫu import động/tĩnh đã có trong HEAD. Warning auth store phát sinh từ import
  động thêm cho mock comments FE018, trong khi app đã import tĩnh auth store.
  Các import đó không tách thành chunk riêng. Không đổi thành eager import chỉ
  để dập warning; mock đang trì hoãn lấy store tới khi xử lý request.
- Browser: NO_COLOR bị bỏ qua do FORCE_COLOR đã được môi trường đặt. Không tác
  động guard, không thay đổi cấu hình môi trường máy để bỏ warning.
- Whitespace: cảnh báo LF → CRLF là chính sách Git hiện hành, không phải trailing
  whitespace. Không đổi cấu hình Git hoặc chuyển toàn bộ newline ngoài phạm vi.

### Rà soát harness và output production

- Harness import component, modal, permission helper và API client production;
  role lấy từ BE, không ghi vào board store, không override quyền tác giả.
  Auth store chỉ được dùng theo luồng client thông thường; không nhúng phiên hay
  bypass đăng nhập. Metadata fixture và trạng thái mở modal nằm ở state harness.
- Bootstrap unit test dùng spy/mock và được ghi rõ giả lập. Hai browser guard
  chỉ quan sát request, không route/fulfill/abort response và không có session.
- Hai guard chứng minh: input UUID ban đầu trống; thiếu phiên thì nút kết nối
  vẫn khóa kể cả khi tick xác nhận; chưa mở modal/chưa gọi `/api/`; query
  `data=mock` không mở harness và không gọi `/api/`.
- Chưa kiểm tra CRUD, permissions qua BE, refresh cookie, đóng/mở hay F5 với
  dữ liệu BE. Không dùng guard để khẳng định persistence hoặc an toàn DB.
- Build chỉ có entry production và assets thông thường; không có file e2e,
  cấu hình Vitest/Playwright hoặc marker UI/storage của harness trong HTML/JS/CSS.
  Không có import harness từ src, không thêm build input hoặc route production.
- Đã rà 16 file thay đổi; không thấy thông tin phiên thật, dữ liệu thật, private
  key/JWT thực hoặc file sinh tạm trong danh sách PR. Các giá trị auth trong unit
  test là chuỗi synthetic do test tạo. Output build và browser cache được Git bỏ
  qua, không đưa vào PR. Quét pattern là kiểm tra bổ trợ, không thay thế review.

### Danh sách file đề xuất đưa vào PR

Đề xuất lấy nội dung **working tree cuối cùng** của 16 file dưới đây. Index vẫn
giữ nguyên 8 blob khôi phục ban đầu; không stage thêm. Ba diff unstaged có sẵn
được giữ nguyên. Lượt này thêm một diff unstaged khai báo jsdom trong test UI;
báo cáo này vẫn là file mới chưa stage. Chưa commit, push hoặc mở PR.

| Nhóm | File | Mục đích |
| --- | --- | --- |
| FE018 | [CardComments.tsx](../apps/web/src/features/boards/comments/CardComments.tsx) | UI, quyền tác giả, draft, pending và loại response cũ |
| FE018 | [CardComments.test.tsx](../apps/web/src/features/boards/comments/CardComments.test.tsx) | 20 test UI/BDD; khai báo jsdom cho full suite |
| FE018 | [comment.ts](../apps/web/src/features/boards/comments/comment.ts) | DTO/schema/permission/error helper |
| FE018 | [commentApi.ts](../apps/web/src/features/boards/comments/commentApi.ts) | CRUD adapter và guard phiên/refresh |
| FE018 | [commentApi.test.ts](../apps/web/src/features/boards/comments/commentApi.test.ts) | 22 test contract và hồi quy phiên |
| FE018 | [commentMock.test.ts](../apps/web/src/features/boards/comments/commentMock.test.ts) | 8 test mock tổng hợp, không suy diễn quyền BE Admin |
| FE018 | [CardDetailsModal.tsx](../apps/web/src/features/boards/components/CardDetailsModal.tsx) | Mount comments trong chi tiết thẻ |
| FE018 | [mockApi.ts](../apps/web/src/mock/mockApi.ts) | Transport comments demo; nêu rõ giới hạn Admin |
| Harness/tài liệu | [comments-real.html](../apps/web/e2e/comments-real.html) | Entry dev riêng |
| Harness/tài liệu | [comments-real.tsx](../apps/web/e2e/comments-real.tsx) | UI harness, UUID fixture và component production |
| Harness/tài liệu | [comments-real.fixture.ts](../apps/web/e2e/comments-real.fixture.ts) | Guard/bootstrap metadata và card qua client thật |
| Harness/tài liệu | [comments-real.test.ts](../apps/web/e2e/comments-real.test.ts) | 8 test chuẩn bị giả lập |
| Harness/tài liệu | [comments-real.vitest.config.ts](../apps/web/e2e/comments-real.vitest.config.ts) | Cấu hình riêng cho test bootstrap |
| Harness/tài liệu | [comments-harness.spec.ts](../apps/web/e2e/comments-harness.spec.ts) | 2 browser guard không gọi nghiệp vụ |
| Harness/tài liệu | [comments-harness.playwright.config.ts](../apps/web/e2e/comments-harness.playwright.config.ts) | Browser guard dùng FE riêng, không tự chạy BE |
| Harness/tài liệu | [pbi-018-real-http-verification.md](./pbi-018-real-http-verification.md) | Hướng dẫn, giới hạn và báo cáo bàn giao này |

Không đề xuất đưa output build, browser traces/cache, config chạy tạm, BE, BDD,
dependency hay lockfile vào PR. KanbanCard chỉ được tái sử dụng, không bị sửa.

### Trạng thái tích hợp thật và điều kiện còn thiếu

Toàn bộ luồng nghiệp vụ với BE thật vẫn **chưa chạy**: tải/gửi, sửa/hủy sửa,
hủy/xác nhận xóa inline, đóng/mở modal, F5/persistence, Member/Observer/Admin,
refresh và dọn dữ liệu. Không thực hiện lại health/proxy probe trong lượt rà soát.

Vận hành cần chuẩn bị bằng chứng DB chỉ chứa dữ liệu tổng hợp và nguồn tạo
môi trường; BE chạy đúng phiên bản/schema và URL, FE origin/cookie phù hợp;
phiên Member A/B, Observer, Admin; UUID workspace/board/list/card thuộc lượt chạy
cùng quan hệ/quyền truy cập; quy tắc ghi nhận và dọn chỉ comment lượt đó sở hữu.
Không gửi password/token/cookie hoặc dữ liệu thật vào chat hay repo. Localhost,
health thành công hoặc fixture có UUID đúng cú pháp đều không tự chứng minh an
toàn DB hoặc membership phù hợp.
