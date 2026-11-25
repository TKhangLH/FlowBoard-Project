# PBI-046 — Tích hợp frontend đính kèm và ảnh bìa

Cập nhật ngày 25/11/2026 trên nhánh `feature/PBI-046-dinh-kem-file-anh-bia-FE`,
sau merge main tại `4f153e3`. Không sửa backend, migration hoặc BDD; chưa commit/push.

## Trạng thái

Hai finding P2 sau review đã sửa trong phạm vi FE: không suy ra mất cover từ
`ATTACHMENT_NOT_FOUND`, và không để Enter/Space tại nút retry mở thẻ cha. Lượt
kiểm chứng mới sau sửa: **91/91 attachments/cover + WebSocket**, **933/933 FE**,
typecheck/lint FE qua; harness local **6/6 qua, 0 skip, exit 0**, gồm Chrome và
phím native trên cả List/Kanban. Chi tiết RED/GREEN và giới hạn ghi riêng bên dưới.

FE đã chuyển sang contract trong [bàn giao BE](pbi-046-attachment-cover-be-handoff.md)
và mã nguồn [attachments BE](../apps/api/src/attachments/). Luồng đề xuất cũ
reserve → PUT signed URL → complete đã được thay bằng **POST multipart**.
Không còn dùng hoặc giả định backend hỗ trợ Idempotency-Key.

Bốn bộ test cũ đã được người dùng duyệt và cập nhật sang contract BE. Toàn bộ
attachments/cover + WebSocket và FE đã qua bằng pnpm ở lượt kiểm chứng trước. Dependency được khôi
phục bằng `pnpm.cmd install --frozen-lockfile`; kiểm tra supply-chain qua, hash
của ba manifest và lockfile giữ nguyên. Không nâng version hoặc đổi cấu hình máy.

Lượt kiểm chứng assertion trước khi sửa hai P2 ngày 25/11/2026: toàn bộ harness FE–HTTP–PostgreSQL–storage
local **4/4 qua, 0 skip, exit 0**, gồm Chrome profile tạm. Assertion header đã được
duyệt riêng và sửa đúng thành so sánh chính xác `private, no-store` cho URL file.
Case từng dừng ở header nay đã thực thi hết cover hai view/reload, gỡ cover giữ file,
xóa file đang làm cover, Activity Log và kiểm tra URL sau xóa.

Yêu cầu đã thống nhất và [BDD hiện tại](features/card_attachments.feature) đều ghi
cover hiển thị trên **Kanban và List View**, không hiện ở Table. Không sửa BDD
trong công việc này.

## Contract đang dùng

Tất cả API dùng phiên đăng nhập, Bearer/cookie, refresh và X-Client-Id hiện có.
ID HTTP là UUID. Adapter kiểm tra envelope và metadata bằng Zod; lỗi HTTP thật
không được chuyển thành thành công bằng mock.

| Thao tác | Route | Kết quả trong `data` |
| --- | --- | --- |
| Upload | `POST /api/cards/:cardId/attachments` | HTTP 201, `Attachment` |
| Danh sách | `GET /api/cards/:cardId/attachments` | `{ attachments, coverAttachment }` |
| Preview/download | `GET /api/cards/:cardId/attachments/:id/url?download=false\|true` | `{ url, expiresIn: 300 }` |
| Xóa file | `DELETE /api/cards/:cardId/attachments/:id` | `null` |
| Đặt cover | `PUT /api/cards/:cardId/cover`, body `{ attachmentId }` | `{ coverAttachment }` |
| Gỡ cover | `DELETE /api/cards/:cardId/cover` | `null` |
| Danh sách thẻ Board | `GET /api/boards/:boardId/cards` | Mỗi thẻ có `coverAttachment: Attachment \| null` |

```ts
type Attachment = {
  id: string; cardId: string; filename: string; mimeType: string; sizeBytes: number
  uploadedBy: { id: string | null; name: string }
  createdAt: string; isImage: boolean; isCover: boolean
}
```

Upload dùng đúng một `FormData.append('file', file)`. Trình duyệt tự tạo
Content-Type/boundary. Chỉ chấp nhận PDF, PNG, JPEG, file không rỗng và tối đa
**10 × 1024 × 1024 byte** ở client. BE tiếp tục quyết định MIME/extension/nội dung
và tính hợp lệ của tên file.

## Hành vi và bảo vệ dữ liệu

- XHR chỉ thay transport byte của HTTP client hiện có: giữ resolveApiUrl,
  Authorization, credentials, X-Client-Id, refresh một lần sau **401 rõ ràng** và
  kiểm tra phiên. Tiến trình dùng số byte thật; 100% vẫn chờ xác nhận của server.
- Không đưa file vào danh sách chính thức trước response thành công. Không tự
  gửi lại POST sau mất mạng/timeout/5xx hoặc response không hợp lệ khiến kết quả
  ghi chưa rõ. Người dùng phải làm mới danh sách trước khi chủ động chọn file lại.
- State theo cardId, khóa thao tác trùng, AbortSignal và phiên bản phiên/yêu cầu
  ngăn phản hồi đến muộn cập nhật thẻ đã đóng/chuyển hoặc tài khoản khác.
- Sau mutation được xác nhận, FE cập nhật kết quả tương ứng rồi đọc lại attachment
  và metadata cover của Board. Lỗi bước đọc được phân biệt với lỗi ghi: giữ kết quả
  đã xác nhận, khóa mutation và chỉ thử lại GET. Gỡ cover giữ file; xóa file đang
  làm cover gỡ cover trên cả hai view ngay sau ACK và xác minh bằng GET.
- Admin/Member được sửa theo canBoard/normalizeBoardRole; Observer chỉ đọc,
  preview/download. State boundary còn kiểm tra Board/List/Card đã archive và
  archive đang xử lý. 401/403/404/413/415/422/503 có xử lý lỗi; BE vẫn quyết định quyền.
- Chỉ ảnh thuộc danh sách đính kèm đã tải mới được chọn làm cover. Metadata
  `coverAttachment` được ánh xạ từ API danh sách thẻ, giữ khi di chuyển và dùng
  chung ở Kanban/List. Không GET danh sách attachment cho từng thẻ để tìm cover.
- URL preview và download tách khỏi metadata. Cache chỉ trong RAM theo phiên,
  card, attachment và mục đích; gộp request trùng, tính hạn từ thời điểm bắt đầu
  request + expiresIn, cấp lại khi hết hạn. Hủy một consumer không hủy request còn
  được consumer khác dùng. Đổi phiên, xóa attachment hoặc GET phát hiện file đã
  bị xóa sẽ xóa cache tương ứng.
- Ảnh lỗi tự cấp URL lại một lần rồi hiện fallback và nút thử lại có focus.
  Nút này không mở thẻ/kích hoạt kéo thả. Ảnh không draggable; không tạo object URL.
- Signed URL không được đưa vào localStorage, database hoặc log. Board cache loại
  cả trường `cover` cũ và `coverAttachment` khi persist/hydrate; metadata luôn được
  đọc lại từ API/fixture. Read Board cũ không được ghi đè cover vừa xác nhận.
- Activity parser nhận `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED`, actorId nullable.
  Upload/xóa được xác nhận làm mới Activity Log kể cả refetch attachment sau đó lỗi.
  BE chịu trách nhiệm ghi log. Không thêm cover event hoặc realtime attachments.
  Hook WebSocket PBI-031 hiện có được giữ nguyên.

## Mock và kiểm thử mới

### Sửa hai finding P2 sau review

- [Attachment store](../apps/web/src/features/boards/attachments/attachmentStore.ts)
  trước đây coi mọi HTTP 404 là thẻ mất và đặt cover null. Nay phân biệt code BE:
  `CARD_NOT_FOUND` mới xác nhận thẻ không tồn tại; `ATTACHMENT_NOT_FOUND` của thao tác
  với B không chứng minh cover A đã bị gỡ. FE giữ cover đã xác nhận, xóa cache URL
  của B khi biết ID, bỏ snapshot attachment cũ rồi tự chạy lại đường GET có guard.
  Không gửi lại PUT/DELETE/POST, không phát Activity callback cho mutation thất bại.
  Nếu GET lỗi, giữ `needsRefresh` để nút thử lại chỉ đọc; GET thành công mới quyết
  định metadata/cover mới. 404 không có code thẻ mất cũng không tự suy ra cover null.
- [Nút retry ảnh](../apps/web/src/features/boards/attachments/CardCover.tsx)
  trước đây chỉ chặn pointer/click nên Enter/Space lan tới ListCardItem, mở thẻ và
  bị handler cha chặn kích hoạt mặc định. Nay dừng lan truyền hai phím tại button,
  không gọi `preventDefault`; click, focus và hành vi button của browser giữ nguyên.
- Regression được thêm **trước sửa production**: lượt Reconcile/Views có 6 lỗi mới,
  17 test qua; lượt cover có 1 lỗi mới, 6 test qua. Failure trực tiếp xác nhận cover
  A bị null, GET đồng bộ không chạy, và keydown bị preventDefault. Sau sửa, ba bộ
  này **30/30 qua**; không đổi assertion cũ, không skip hoặc tăng timeout.
- [Reconcile regression](../apps/web/src/features/boards/attachments/attachmentReconcile.test.ts)
  kiểm tra cache A vẫn dùng được/B bị vô hiệu hóa; GET-only recovery và retry khi
  đọc lỗi; GET cũ bị abort/không ghi đè sau mutation mới hoặc đổi phiên; nhánh
  `CARD_NOT_FOUND` riêng. [Cover regression](../apps/web/src/features/boards/attachments/cover.test.tsx)
  đi qua adapter HTTP và kiểm tra cả Kanban/List giữ A trong khi GET chờ và sau GET.
- [Unit bàn phím](../apps/web/src/features/boards/attachments/attachmentViews.test.tsx)
  phát keydown/keyup Enter và Space, kiểm tra không preventDefault/không mở thẻ,
  rồi mô phỏng click mặc định mà jsdom không tự sinh. Đây không phải bằng chứng
  kích hoạt native; [Chrome smoke](../apps/web/integration/browser-smoke.ts) bổ sung
  `press('Enter')`/`press('Space')` trên nút thật ở cả List/Kanban, quan sát GET URL
  thành công, ảnh decode và bộ đếm mở thẻ. Chỉ lỗi GET preview được giả lập để vào
  fallback; bỏ lỗi trước khi nhấn phím để URL/bytes được lấy từ BE/storage local thật.
- [Harness HTTP](../apps/web/integration/pbi046.local.test.tsx) thêm kịch bản upload
  A/B thật, đặt A, xóa B ngoài store rồi PUT B nhận 404; xác minh GET giữ A trên cả
  hai view và chỉ một PUT. Các luồng upload/download/reload/gỡ cover/xóa cũ giữ nguyên.

[Mock adapter riêng](../apps/web/src/features/boards/attachments/attachmentFixture.ts)
dùng DTO mới và IndexedDB `flowboard-pbi046-fixture-v2`, phân vùng theo tài khoản/thẻ.
Dữ liệu file demo là data URL riêng; không phải signed URL API. Mock không tự thay
thế lỗi API thật và không đo tiến trình upload mạng. Test không có IndexedDB dùng
fixture trong bộ nhớ, không chứng minh reload IndexedDB trong trình duyệt thật.

Bốn bộ test được duyệt đã thay fixture/assertion như sau, giữ các mục tiêu bảo vệ:

- [attachment.test.tsx](../apps/web/src/features/boards/attachments/attachment.test.tsx):
  upload trả Attachment rồi GET lại snapshot; snapshot dùng coverAttachment metadata.
  Kịch bản mất mạng dùng GET để tìm kết quả ghi chưa rõ, không POST lại. Thêm kiểm tra
  ACK thành công/refetch lỗi chỉ thử lại GET, quyền archive, Observer preview/download.
  Cover set/remove không phát sinh callback Activity; xóa attachment vẫn làm mới log.
- [attachmentApi.test.ts](../apps/web/src/features/boards/attachments/attachmentApi.test.ts):
  multipart một field file, auth/client ID và progress, không tự Content-Type/boundary,
  không Idempotency-Key/reserve/complete. Kiểm tra URL expiresIn, DELETE data:null,
  metadata/actor nullable và từ chối event cover mà BE không phát.
- [cover.test.tsx](../apps/web/src/features/boards/attachments/cover.test.tsx):
  metadata từ card-list và URL riêng; GET URL dùng chung giữa hai view, TTL/đổi phiên,
  bounded image retry/fallback, reload/di chuyển, mở thẻ/sửa tiêu đề. Read Board cũ
  được giải quyết sau một DELETE cover đã ACK/refetch, phải giữ cover null mới.
- [attachmentFixture.test.ts](../apps/web/src/features/boards/attachments/attachmentFixture.test.ts):
  metadata mới, upload trả một file, URL riêng, delete trả void rồi xác minh GET,
  gỡ cover giữ file và xóa file đang làm cover gỡ cả hai. Mock data URL không phải
  signed URL API. Lượt đó không đổi kỳ vọng test ngoài bốn file được duyệt;
  assertion header của harness được duyệt riêng trong lượt kiểm chứng sau.

Các bộ regression hiện có tiếp tục được chạy:

- [Contract HTTP](../apps/web/src/features/boards/attachments/attachmentContract.test.ts):
  multipart đúng field, auth/client ID, không đặt Content-Type/Idempotency-Key,
  progress/chờ ACK, refresh 401, hủy/đổi phiên, lỗi HTTP/mạng, DTO thực tế,
  DELETE null, URL TTL/mục đích/cache/dedup và nullable actor/uploader.
- [Reconcile](../apps/web/src/features/boards/attachments/attachmentReconcile.test.ts):
  xác nhận ghi khác refetch, GET-only retry, không lặp upload/delete, cover
  set/remove/delete, quyền/archive, response muộn/đổi phiên và xóa URL cache.
- [Hai view](../apps/web/src/features/boards/attachments/attachmentViews.test.tsx):
  Kanban/List, reload, kéo thẻ, gộp URL request, fallback/retry và mở chi tiết.

Test response muộn mới ghi nhận cover của **cả hai thẻ** trước khi giải quyết
upload cũ, kiểm tra cả hai không đổi, signal bị abort, file cũ không xuất hiện
ở thẻ mới/cũ và callback lưu không chạy. Test UI đã duyệt cũng chụp bản sao cover của cả hai thẻ trước response cũ và kiểm tra cả hai giữ nguyên.

## Harness API thật cô lập

[Launcher FE](../apps/web/scripts/test-pbi046-local.ts) giữ các kiểm tra an toàn
của [launcher BE](../apps/api/scripts/test-pbi046-local.ts): môi trường con chỉ
nhận biến hệ thống cần thiết, PostgreSQL mới trong thư mục tạm, kiểm tra
loopback/cổng/role/cluster/data_directory và marker theo run ID trước schema/data.
Chỉ áp DDL/migration có sẵn lên DB tổng hợp này. Storage local cùng thư mục tạm;
dừng cluster và kiểm tra đường dẫn trước khi dọn. Không dùng database chung.

[Server fixture](../apps/web/integration/local-server.ts) dùng buildApp,
repository và LocalStorageProvider thật, chạy bằng Node riêng để tránh transform
BE/native module trong jsdom. Artifact được biên dịch vào cache bị Git bỏ qua
của package API để resolve đúng dependency đã khai báo. API source, migration,
manifest và lockfile không đổi. IDs/token tổng hợp đi qua IPC riêng, không qua
stdout hoặc URL. Test xác minh lại marker/cluster; server đóng qua IPC sau suite.

[Test HTTP](../apps/web/integration/pbi046.local.test.tsx) dùng adapter FE/XHR thật,
kiểm tra upload/progress, preview/download bytes và headers, cover hai view/reload,
delete data:null/refetch, Activity Log, Observer/archive, nullable ID và BE từ
chối nội dung giả MIME. Không mock method của adapter.

[Browser smoke](../apps/web/integration/browser-smoke.ts) dùng Chrome hệ thống
với profile/context tạm và chromiumSandbox bật, không dùng profile người dùng.
[Fixture UI](../apps/web/integration/browser-entry.tsx)
mount các component production CardAttachments, KanbanCard, ListCardItem; dữ liệu
và signed URL đến từ HTTP BE thật. Kiểm tra file picker, giải mã ảnh, byte download,
cover cả hai view, reload, gỡ cover giữ file và xóa file đang làm cover. Đây là
kiểm thử component tích hợp, không phải nghiệm thu toàn bộ luồng đăng nhập/dashboard.

Các lệnh đã chạy từ repo ở lượt kiểm chứng trước, không thay chính sách PowerShell:

```text
pnpm.cmd install --frozen-lockfile
pnpm.cmd --filter web test src/features/boards/attachments src/shared/services/websocket.test.ts --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web test --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web typecheck
pnpm.cmd --filter @flowboard/api typecheck
pnpm.cmd --filter web lint
pnpm.cmd --filter @flowboard/api lint
pnpm.cmd --filter web exec vite build --config vite.pbi046-browser.config.ts
pnpm.cmd --filter web test:pbi046:local
pnpm.cmd --filter web exec tsc -p tsconfig.pbi046-integration.json
```

Frozen install ban đầu bị sandbox chặn khóa pnpm store; chạy ngoài sandbox qua
luồng xin quyền của công cụ đã thành công. Supply-chain policy kiểm tra 547 entry
đã qua; resolution dùng lockfile hiện có. Sau khôi phục, các lệnh pnpm kiểm tra
web/API chạy được, không cần executable thay thế.

## Kết quả lượt trước — không chạy lại trong lượt sửa assertion

Giữ số liệu sau merge từ lượt trước; không dùng các số liệu này để khẳng định
đã chạy lại unit/typecheck/lint trong lượt chỉ sửa header và tài liệu:

| Bộ kiểm tra | Kết quả |
| --- | --- |
| Attachments/cover + WebSocket, 1 worker | **83/83 qua**, 8 file, 0 skip; attachments/cover 67, WebSocket 16 |
| Toàn bộ FE, 1 worker | **925/925 qua**, 78 file, 0 skip, exit 0 |
| Typecheck web | Qua bằng pnpm, exit 0 |
| Typecheck API | Qua bằng pnpm, exit 0 |
| Typecheck launcher/server Node và harness FE riêng | Qua |
| Lint web | Qua, 7 cảnh báo có sẵn ngoài phạm vi |
| Lint API | Qua, 4 cảnh báo labels/authorization có sẵn |
| Browser fixture build | Qua; còn cảnh báo deprecation inlineDynamicImports trong bundle test |
| FE–HTTP–PostgreSQL–storage local + Chrome ở lượt trước | **3 qua / 1 lỗi**, 4 test, 0 skip, exit 1; sai kỳ vọng Cache-Control, được sửa và chạy lại toàn bộ ở lượt dưới |

## Kết quả tích hợp lượt sửa assertion trước sửa P2 — 25/11/2026

Lệnh chạy nguyên harness hiện có, không chỉ lọc case header:

```text
pnpm.cmd --filter web test:pbi046:local
```

| Bộ kiểm tra | Kết quả lượt này |
| --- | --- |
| Lượt trong sandbox | Bị chặn khi `pg_ctl` tạo restricted token (error 87); chưa chạy test; launcher xác nhận dọn tài nguyên |
| Chạy lại qua luồng xin quyền công cụ | **4/4 test qua**, 1 file, **0 skip, exit 0**; Vitest 36,88 giây |
| Multipart, progress, preview/download | Qua; byte file, disposition và Cache-Control chính xác ở cả URL preview/download |
| Cover và Activity Log qua FE/HTTP thật | Qua: Kanban/List, tải lại dữ liệu, gỡ cover giữ file, xóa cover/file, refetch, event thêm/xóa và URL trả 404 sau xóa |
| Quyền và validation BE | Qua: Observer/archive, uploader/actor ID nullable, từ chối nội dung giả MIME |
| Chrome hệ thống, sandbox bật, profile tạm | Qua (5,005 giây): upload, decode ảnh, byte download, cover Kanban/List, reload trang, gỡ cover giữ file, xóa file đang làm cover; kiểm tra Activity Log từ BE sau luồng browser |
| Dọn tài nguyên | Chrome đóng trong `finally`; launcher xác nhận cluster đã dừng và thư mục tạm PostgreSQL/storage đã xóa sau kiểm tra đường dẫn |
| Supabase/Staging/Production | Không chạy, chưa xác minh |

Launcher tự build browser fixture và compile server trước khi tạo cluster;
các bước này đều thành công trong lượt hiện tại. Cảnh báo deprecation
`inlineDynamicImports` của bundle test vẫn còn, không có lỗi mới. Disposable guard
giữ nguyên; chỉ dùng cluster loopback, storage/profile tạm và dữ liệu tổng hợp.

Các lượt harness lỗi được giữ rõ: sandbox chặn pg_ctl; một lượt lỗi đường dẫn
DDL /@fs trên Windows; các lượt khác hết hạn khi nạp BE trong jsdom hoặc chờ
tsx/server ready. Sau đó đã sửa context dependency của artifact Node, cấp API URL
trước khi Vite nạp module, giữ constructor AbortSignal Node cho native fetch,
và cấu hình bundle library cho trình duyệt. Đây là lỗi setup/runner, không gọi
là test production đã pass ở các lượt đó.
Vitest đánh dấu các case chưa thực thi khi beforeAll lỗi; không thêm skip/skipIf,
không xóa case hoặc tăng timeout để che lỗi. Mỗi lượt launcher kết thúc đã báo
dừng cluster và xóa thư mục tạm sau khi kiểm tra. Setup hiện dùng server Node
biên dịch trước; thời hạn hook/test/launcher hiện có được giữ nguyên. Launcher
tự build bundle browser và compile server trước khi tạo cluster. Bản kiểm tra
type bổ sung được tách FE/browser và Node/server theo cấu hình tương ứng;
không áp cờ noUnused của FE lên mã API hoặc sửa unused code BE để đạt pass.

**Assertion được duyệt riêng:** [Cache-Control](../apps/web/integration/pbi046.local.test.tsx#L129)
đã đổi duy nhất từ `toBe('no-store')` thành `toBe('private, no-store')`.
[Route tải file BE](../apps/api/src/attachments/routes.ts#L70) đặt chính xác
`private, no-store`; `no-store` riêng thuộc API metadata. Giữ so sánh chính xác,
không chuyển sang contains hoặc bỏ kiểm tra. Không sửa kỳ vọng khác. Sau sửa,
toàn bộ case đầu và ba case còn lại đều qua trong cùng lượt harness đầy đủ.

Lượt phê duyệt chỉ header trước sửa P2 chỉ sửa assertion trên và báo cáo; không sửa production
FE hoặc harness setup. Không chạy lại toàn bộ FE 925 test, unit regression,
typecheck/lint vì không thay đổi implementation. Các số liệu này ở bảng lượt trước;
lượt toàn bộ FE một worker trước đó không có lỗi timeout. Không tái chạy checkout
HEAD riêng và không gán lỗi mới cho HEAD.

## Kết quả mới sau sửa hai P2 — 25/11/2026

Các số liệu dưới đây lấy từ lượt chạy sau thay đổi production, không tái sử dụng
925 test hoặc harness 4/4 của lượt trước:

| Kiểm tra | Kết quả mới |
| --- | --- |
| RED trước sửa production | Reconcile/Views: 6 lỗi mới, 17 qua; cover: 1 lỗi mới, 6 qua. Nhánh CARD_NOT_FOUND riêng đã qua từ trước sửa |
| GREEN ba bộ regression liên quan | **30/30 qua**, 3 file, exit 0 |
| Attachments/cover + WebSocket, 1 worker | **91/91 qua**, 8 file, 0 skip, exit 0; attachments/cover 75, WebSocket 16 |
| Toàn bộ FE, 1 worker | **933/933 qua**, 78 file, 0 fail/pending/todo, exit 0; reporter JSON xác nhận success=true |
| Typecheck FE | `pnpm.cmd --filter web typecheck`: qua, exit 0 |
| Lint FE | `pnpm.cmd --filter web lint`: qua, exit 0; 7 cảnh báo có sẵn, không thêm cảnh báo |
| Typecheck harness FE/browser | `pnpm.cmd --filter web exec tsc -p tsconfig.pbi046-integration.json`: qua, exit 0 |
| Compile launcher/server và browser build | Qua trong lệnh harness; giữ cảnh báo deprecation inlineDynamicImports của bundle test |
| Harness FE–HTTP–PostgreSQL–storage local | **6/6 qua**, 1 file, **0 skip, exit 0**, Vitest 43,99 giây; PostgreSQL 18.7 trên cluster tạm loopback đã xác minh danh tính |
| Regression 404 qua API thật | Qua: upload A/B, A là cover, xóa B ngoài store, PUT B lỗi; GET đồng bộ giữ A ở cả hai view, chỉ một PUT |
| Chrome luồng cũ | Qua (6,352 giây): upload, preview/decode, byte download, cover hai view, reload, gỡ cover giữ file và xóa file đang làm cover |
| Chrome bàn phím mới | Qua (4,175 giây): Enter và Space trên nút retry ở cả List/Kanban; có GET URL 200 và ảnh decode sau mỗi lần, số lần mở thẻ vẫn 0 |
| Dọn tài nguyên | Cả lượt sandbox bị chặn và lượt được cấp quyền đều xác nhận dừng cluster/xóa thư mục tạm; Chrome đóng trong finally, dùng profile/context tạm |
| `git diff --check` | Qua |

Lệnh chạy lại trong lượt sửa P2:

```text
pnpm.cmd --filter web test src/features/boards/attachments/attachmentReconcile.test.ts src/features/boards/attachments/attachmentViews.test.tsx --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web test src/features/boards/attachments/cover.test.tsx --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web test src/features/boards/attachments/attachmentReconcile.test.ts src/features/boards/attachments/attachmentViews.test.tsx src/features/boards/attachments/cover.test.tsx --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web test src/features/boards/attachments src/shared/services/websocket.test.ts --maxWorkers=1 --minWorkers=1
pnpm.cmd --filter web typecheck
pnpm.cmd --filter web lint
pnpm.cmd --filter web exec tsc -p tsconfig.pbi046-integration.json
pnpm.cmd --filter web test --maxWorkers=1 --minWorkers=1 --reporter=json --outputFile=node_modules/.cache/pbi046-p2-fe.json
pnpm.cmd --filter web test:pbi046:local
```

Lượt harness trong sandbox bị chặn bởi `pg_ctl: could not create restricted token`
(error 87), chưa chạy test; cleanup đã xác nhận. Chạy lại đúng lệnh qua luồng cấp
quyền công cụ đạt kết quả 6/6 trên. Không vô hiệu sandbox/guard, không đổi timeout,
không cài dependency hoặc thay cấu hình máy. Browser regression chỉ giả lập lỗi
đọc preview để vào fallback; các mutation, GET phục hồi, URL/bytes thành công và
storage dùng backend local thật. Không suy diễn thành kiểm chứng Supabase.

Không chạy lại typecheck/lint API vì không sửa backend; các kết quả API ở bảng
lượt trước vẫn là bằng chứng lịch sử. Report JSON/build nằm trong cache bị Git bỏ
qua, không phải file cần commit. Production FE lượt này chỉ sửa hai vị trí P2;
test liên quan được bổ sung, các assertion cũ và WebSocket PBI-031 giữ nguyên.

## Giới hạn và bàn giao

- Tích hợp API/storage local đạt trong phạm vi harness trên; browser fixture mount
  component production, chưa thay thế nghiệm thu toàn bộ đăng nhập/dashboard.
- Không kiểm chứng dịch vụ Supabase, staging hoặc production.
- Mock IndexedDB qua reload trên trình duyệt thật không thuộc browser fixture API
  local; test Node/jsdom dùng bộ nhớ không chứng minh persistence IndexedDB.
- Không sửa backend, migration hoặc BDD. Không đọc/in file môi trường, khóa hoặc
  dữ liệu người dùng thật; không commit/push/merge PR.

Các file production chính đã có từ lượt trước:
[module attachments](../apps/web/src/features/boards/attachments/),
[HTTP client](../apps/web/src/api.ts),
[Card mapping](../apps/web/src/features/boards/archive/archiveApi.ts),
[Board refresh](../apps/web/src/features/boards/archive/archiveStore.ts),
[Board cache](../apps/web/src/features/boards/stores/useBoardStore.ts),
[Table schema](../apps/web/src/features/boards/table/tableApi.ts),
[Kanban integration](../apps/web/src/features/boards/components/KanbanBoard.tsx),
[Activity parser](../apps/web/src/features/boards/activity/activityApi.ts).
