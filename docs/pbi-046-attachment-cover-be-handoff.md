# PBI-046 — Backend attachments & cover: API Contract và kiểm chứng

Ngày: 24/11/2026. Nhánh: `feat/pbi-046-attachments`. Chưa commit/push/PR/deploy.

## Phạm vi và khảo sát

- Đã đọc toàn bộ bản brief đính kèm `C:/Users/huuta/Downloads/pbi-046-attachment-cover-ai-brief.md`; tại thời điểm khảo sát không có bản `docs/pbi-046-attachment-cover-ai-brief.md` trong repo.
- Triển khai backend, migration, storage, validation, Activity Log, cleanup và test. Không sửa Frontend hoặc `.feature`; không đọc `.env`, không kết nối database chung/Supabase thật, không triển khai Production.
- Repo dùng UUID, `cards.list_id -> lists.board_id`, `board_members.role = Admin/Member/Observer`, PostgreSQL qua `pg` và Drizzle schema. Tái sử dụng `createBoardAuthorization`, authentication Bearer và bảng `activity_logs`.
- Chuẩn envelope hiện có: `{ data, message? }`; lỗi `{ error: { code, message, details? } }`. Normalizer biến 204 thành 200, nên các API DELETE mới chủ động trả **200 `{ data: null }`**.
- Migration mới nhất trước thay đổi là `0013_email_notifications.sql`. Hai migration `0008` trùng số là lịch sử có sẵn; không sửa. Journal Drizzle hiện chỉ đến `0005`; `db:migrate` hiện là reconciliation baseline auth/workspace, không tự chạy các SQL additive mới. Không quảng cáo rằng `pnpm db:migrate` sẽ tự áp dụng PBI-046.
- Avatar PBI-043 được encode thành data URL, lưu `users.avatar_url` trong DB, không lưu filesystem Render. Không cần chuyển dữ liệu avatar trong PBI này.

## API Contract

Các endpoint `/api` yêu cầu `Authorization: Bearer <accessToken>` và trả `Cache-Control: no-store`. Mọi ID là UUID. Chưa đăng nhập: 401. Người đăng nhập ngoài Board: 403. Observer chỉ đọc. Admin/Member được sửa nếu Board/List/Card chưa archive.

| Method | Path | Body/query | Thành công | Quyền |
|---|---|---|---|---|
| POST | `/api/cards/:cardId/attachments` | multipart, đúng một file tại field `file`, không thêm field khác | 201 `{ data: Attachment }` | Admin/Member |
| GET | `/api/cards/:cardId/attachments` | — | 200 `{ data: { attachments: Attachment[], coverAttachment: Attachment \| null } }` | Admin/Member/Observer |
| GET | `/api/cards/:cardId/attachments/:attachmentId/url` | `download=true\|false`, mặc định false | 200 `{ data: { url, expiresIn: 300 } }` | Admin/Member/Observer |
| DELETE | `/api/cards/:cardId/attachments/:attachmentId` | — | 200 `{ data: null }` | Admin/Member |
| PUT | `/api/cards/:cardId/cover` | JSON `{ "attachmentId": "<UUID>" }` | 200 `{ data: { coverAttachment: Attachment } }` | Admin/Member |
| DELETE | `/api/cards/:cardId/cover` | — | 200 `{ data: null }` | Admin/Member |

API hiện có `GET /api/boards/:boardId/cards` bổ sung `coverAttachment: Attachment | null` trên từng Card, gồm các Card trong nhóm. Không trả signed URL cố định hoặc storage key. Trường này độc lập với view; FE quyết định hiển thị sau khi BA chốt.

Ví dụ metadata (nằm trong envelope `data`):

```json
{
  "id": "<attachment UUID>",
  "cardId": "<card UUID>",
  "filename": "thiết kế đăng nhập.png",
  "mimeType": "image/png",
  "sizeBytes": 243812,
  "uploadedBy": { "id": "<user UUID>", "name": "Member User" },
  "createdAt": "2026-11-24T00:00:00.000Z",
  "isImage": true,
  "isCover": false
}
```

`uploadedBy.id` có thể null sau khi tài khoản bị xóa; tên fallback là `Người dùng đã xóa`. Thời gian có timezone; FE parse ISO timestamp thay vì dựa vào chuỗi định dạng cố định. Danh sách attachment sắp tăng theo `created_at, id`; không phân trang trong PBI này.

| HTTP | Code | Trường hợp |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_FILENAME`, `EMPTY_FILE` | UUID/body/query sai, thiếu/nhiều file, tên không hợp lệ, file rỗng |
| 401 | `UNAUTHENTICATED` | Token thiếu/hết hạn/không hợp lệ |
| 403 | `FORBIDDEN` | Không có quyền Board hoặc quyền sửa; tài nguyên archive không được sửa |
| 404 | `CARD_NOT_FOUND`, `ATTACHMENT_NOT_FOUND` | Card không tồn tại; attachment không tồn tại/khác Card/đã xóa |
| 413 | `FILE_TOO_LARGE` | `Kích thước file không được vượt quá 10MB` |
| 415 | `INVALID_FILE_TYPE` | `Định dạng file không hợp lệ` |
| 422 | `COVER_MUST_BE_IMAGE` | `Chỉ có thể đặt ảnh làm ảnh bìa` |
| 503 | `STORAGE_UNAVAILABLE`, `ATTACHMENT_UNAVAILABLE`, `AUTHORIZATION_UNAVAILABLE` | Storage/DB/kiểm tra quyền tạm lỗi; không trả chi tiết nội bộ |

Xóa lại một attachment đã soft-delete trong đúng Card trả 200, không tạo Activity Log lần hai. Attachment không thuộc Card vẫn trả 404. Gỡ cover là idempotent và không xóa attachment. Xóa attachment đang làm cover tự clear cover trong cùng transaction.

## Tích hợp FE

1. Tạo `FormData`, `append('file', file)` và gửi POST bằng auth hiện có. Để browser tự đặt multipart boundary, không tự set Content-Type.
2. Reload danh sách sau upload/delete; dùng `filename`, `sizeBytes`, `uploadedBy`, `createdAt`, `isImage`, `isCover` để hiển thị. Escape tên file như văn bản.
3. Khi preview ảnh hoặc tải file, gọi endpoint `/url` bằng Bearer. Với download dùng `?download=true`; mở URL trả về. Ảnh có thể dùng URL làm `src`, không cần đính kèm access token vào URL.
4. TTL là 300 giây; xin URL mới khi hết hạn. Không lưu lâu hoặc đưa URL vào database/log. Quyền Board được kiểm tra lại mỗi lần cấp URL. URL đã cấp là bearer capability, có thể còn dùng đến hết TTL sau khi user rời Board.
5. PUT cover chỉ nhận attachment ảnh còn hiệu lực trong chính Card. Sau set/clear/delete, refetch danh sách Card và attachment. Chưa có sự kiện realtime attachment/cover trong stream due-date hiện có.
6. Observer chỉ có list/preview/download; FE ẩn thao tác sửa, BE vẫn kiểm tra tại mọi endpoint. Confirmation xóa thuộc FE, chưa triển khai trong PBI backend này.
7. **Phụ thuộc tích hợp FE:** `apps/web/src/features/boards/activity/activityApi.ts` hiện dùng Zod enum chỉ có 5 action cũ. FE phải bổ sung `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED` trước khi tích hợp uploads thật; nếu không, parser có thể từ chối cả response Activity Log của Card có attachment. Đây là phát hiện từ review mã nguồn, chưa phải test UI end-to-end và chưa sửa Frontend.

File hợp lệ: PDF (`application/pdf`), PNG (`image/png`), JPG/JPEG (`image/jpeg`); extension, MIME khai báo và magic bytes phải khớp. File có kích thước từ 1 đến **10,485,760 byte**, bao gồm đúng giới hạn. Chặn EXE/BAT/SVG/HTML, signature giả, filename traversal/control/HTML delimiters và tên dài hơn 255 byte UTF-8. Đây là kiểm tra định dạng/signature, chưa có antivirus hoặc pipeline decode/thumbnail.

## Storage, transaction và cleanup

- `StorageProvider`: `put`, `getSignedUrl`, `delete`. Key ngẫu nhiên `cards/<cardUUID>/<attachmentUUID>`; không dùng tên gốc/email làm key.
- Local: thư mục private `.cache/attachments`, không public static. URL HMAC `/files/attachments/:token`, TTL tối đa 300 giây; kiểm tra biểu diễn base64url chuẩn và so chữ ký constant-time. Endpoint trả bytes gốc, `nosniff`, no-store và Content-Disposition an toàn. Signing key nằm trong RAM; restart làm URL cũ mất hiệu lực. Local chỉ phục vụ `development`/`test` (hoặc NODE_ENV chưa đặt), bị chặn ở môi trường khác và Render. Base URL phải là origin HTTP(S), không có credentials/path/query/fragment.
- Supabase: bucket phải có sẵn và private; startup kiểm tra `public === false`, fail closed nếu thiếu config/bucket public. Server thực hiện REST upload/delete/sign với timeout, không đưa credential xuống client. Tham khảo [private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals) và [signed URLs](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl).
- Reservation trong `attachment_objects` được commit **trước upload**, mặc định cleanup sau một giờ. Transaction giữ lock reservation trong khi upload, insert metadata và Activity Log; commit thành công thì tắt lịch cleanup. Process chết hoặc DB rollback vẫn giữ được key để retry; kiểm tra metadata sống trước khi bù trừ, kể cả trường hợp mất ACK của COMMIT.
- Upload/delete ghi `ATTACHMENT_ADDED`/`ATTACHMENT_REMOVED` vào bảng Activity Log hiện có bằng cùng transaction/client với metadata. Nội dung tương ứng `đã đính kèm file '...'`, `đã đính kèm ảnh '...'`, `đã gỡ bỏ đính kèm '...'`.
- Writer khóa theo thứ tự Board rồi Card, kiểm tra lại ownership và membership trong transaction. Cover chỉ chọn ảnh còn sống, cùng Card. Không thêm versioning mới.
- Xóa file: soft-delete + clear cover + Activity Log trước, rồi best-effort xóa đúng object. Storage lỗi không khôi phục file hiển thị hoặc tạo 5xx giả; retry được lưu trong DB. Trigger trên physical DELETE giữ key cleanup khi Card/List/Board cascade.
- Runtime cleanup chạy ngay khi API listen, mỗi 60 giây sau đó, tối đa 25 object/lượt. Dùng `FOR UPDATE SKIP LOCKED`, retry sau một phút khi storage lỗi; dừng timer và chờ sweep trước khi đóng Pool. Log lỗi chỉ có event an toàn, không bytes/URL/key/credential. API phải đang chạy để retry tiếp tục; backlog vẫn giữ qua restart.
- Trước khi xóa bytes, worker kiểm tra lại metadata còn hiệu lực bằng statement mới sau khi khóa object; lịch cleanup cũ được hủy nếu attachment còn sống. Worker không khóa metadata trong transaction đang giữ lock object. Dấu `card_attachments.storage_deleted_at` được đồng bộ bằng statement riêng, có giới hạn/SKIP LOCKED trước và sau sweep, tự phục hồi nếu process ngắt giữa hai bước. Cách này tránh deadlock với trigger xóa Card lấy lock metadata trước object.

## Cấu hình và migration an toàn

Chỉ liệt kê tên cấu hình; không lấy hoặc cung cấp giá trị bí mật:

| Biến | Cách dùng |
|---|---|
| `ATTACHMENT_STORAGE` | `local` trong dev/test; `supabase` trong production |
| `ATTACHMENT_LOCAL_DIR` | Thư mục private local; mặc định `.cache/attachments` |
| `ATTACHMENT_BASE_URL` | Origin API dùng trong URL local; mặc định `http://localhost:<PORT hoặc 3001>` |
| `ATTACHMENT_ALLOWED_MIMES` | CSV, mặc định PDF/PNG/JPEG; chỉ cho phép thu hẹp tập đã hỗ trợ |
| `SUPABASE_URL` | URL HTTPS của dịch vụ Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Credential chỉ phía server, cấu hình qua secret manager của môi trường |
| `ATTACHMENT_BUCKET` | Tên bucket riêng tư dành cho attachments |

Migration mới: `apps/api/drizzle/0014_card_attachments.sql`. Tạo `attachment_objects`, `card_attachments`, indexes; thêm `cards.cover_attachment_id` nullable với FK `ON DELETE SET NULL`, trigger cleanup; bật RLS không có browser policy trên hai bảng mới. Kết nối backend phải là owner/BYPASSRLS role tin cậy; browser đi qua Fastify.

Trước rollout: review SQL và baseline thực tế, backup theo quy trình nhóm; cấu hình bucket private và server config trước khi bật phiên bản API mới. Sau phê duyệt, người vận hành áp dụng **nguyên file 0014 trong một transaction** lên database đích đã có cards/users/activity_logs; kiểm tra bảng/index/FK/trigger/RLS và thẻ cũ có cover null. Không dùng `db:push` hoặc chỉnh journal cũ để vượt kiểm tra. SQL này là migration áp dụng một lần; không tự chạy lại sau khi đã ghi nhận triển khai.

Không cần backfill. Rollback migration trước commit đã được kiểm tra trên cluster tạm. Sau khi có uploads thật, không DROP bảng/column để rollback ứng dụng: giữ schema additive, dừng writer PBI-046, xử lý objects/reservations theo review dữ liệu trước mọi thay đổi phá hủy. Chưa chạy migration lên Supabase/Staging/Production.

## Kiểm chứng thực tế

Môi trường: Windows; Node/pnpm của repo, Vitest 3.2.7; PostgreSQL **18.6** từ cluster mới tạo, port ngẫu nhiên trên `127.0.0.1`. Launcher loại bỏ config DB/credential/dotenv kế thừa, kiểm tra data-directory/cluster-name/host/port/user/database và marker UUID, rồi dừng server/xóa thư mục tạm sau test.

TDD: bộ validation/storage và API/migration được viết trước, RED do module chưa có. Các test bổ sung cover list, RLS, URL local đã RED vì thiếu metadata/RLS và URL bị router từ chối, rồi GREEN sau sửa triển khai. Setup migration bị trùng bảng/index được sửa trong phạm vi user đã duyệt; không nới assertion hoặc sửa BDD/test cũ.

| Lệnh | Kết quả |
|---|---|
| `pnpm.cmd test` (review 24/11) | API: **912 pass, 0 fail, 108 skip**, 64 file pass/10 file skip; web: **840 pass, 2 fail**, 68 file pass/2 file fail. Lệnh toàn repo exit 1; hai lỗi FE tái hiện khi chạy lại chế độ chuẩn |
| `pnpm.cmd --filter web exec vitest run --maxWorkers=1 --no-file-parallelism` | **842 pass, 0 fail, 0 skip**, 70 file pass. Không thay đổi code hoặc assertion FE |
| `pnpm.cmd --filter @flowboard/api test:pbi046:local` | **30 pass, 0 fail, 0 skip**; migration upgrade với dữ liệu Card có sẵn, transaction rollback, FK/SET NULL/cascade/index/RLS, API và cleanup |
| `pnpm.cmd --filter @flowboard/api test:pbi049:local` | **17 mention + 1 legacy comment pass, 0 fail, 0 skip** trên cluster tạm đã áp dụng 0014; cluster đã dừng và xóa |
| `pnpm.cmd --filter @flowboard/api exec vitest run tests/attachments.test.ts tests/attachments.local-http.test.ts tests/attachments.guard.test.ts tests/attachments.runtime.test.ts tests/card.list.test.ts tests/card.routes.test.ts tests/activity.test.ts tests/activity.routes.integration.test.ts` | **97 pass, 0 fail, 0 skip**; validation/storage/local HTTP/guard/runtime và regression Card/Activity |
| `pnpm.cmd typecheck` | Pass API và web |
| `pnpm.cmd lint` | Exit 0; 4 warning API và 7 warning web có sẵn ngoài phần thay đổi |
| `pnpm.cmd build` | Pass API và web; warning web chunk >500 kB và dynamic/static import có sẵn |
| `git diff --check` | Pass |

Các suite PostgreSQL/SMTP/dịch vụ ngoài được guard skip trong lệnh test mặc định; PBI-046 PostgreSQL được chạy riêng bằng launcher ở trên. Không suy diễn các suite bị skip thành đã pass. Supabase adapter chỉ được kiểm tra HTTP mock (bucket private/public, upload, signed URL); chưa có kiểm chứng end-to-end với bucket Supabase thật.

Hai lỗi FE ở chế độ chuẩn:

- `CardComments.test.tsx`, scenario gửi bình luận: `Unable to find role="dialog"` sau khi mở Card.
- `CardChecklists.test.tsx`, scenario tạo checklist: `Unable to find role="button" and name "Checklist"`.

Cùng mã nguồn/assertion, toàn bộ 842 test FE pass khi chạy tuần tự. Đây là bằng chứng lỗi phụ thuộc cách chạy/timing; chưa kết luận nguyên nhân gốc, không quy về Backend PBI-046 và không sửa/nới test FE. Không được tuyên bố `pnpm test` toàn repo đã xanh. Log lần chạy lại được giữ cục bộ trong `.cache/pbi046-regression-review.log`; log FE tuần tự ở `.cache/pbi046-web-review.log` (đều bị gitignore).

| BDD | Kết quả backend | Giới hạn kiểm chứng |
|---|---|---|
| 1. Đính kèm PDF | 201, metadata/uploader/size và Activity Log nguyên tử | Chưa kiểm UI |
| 2. Đính kèm ảnh/preview | PNG hợp lệ, isImage, URL có chữ ký, log ảnh | Không dựng thumbnail riêng; chưa kiểm UI |
| 3. Đặt cover | Chỉ ảnh sống cùng Card, trả metadata trong Card list | Kanban/List còn cần BA/Lead chốt |
| 4. Gỡ attachment | Ẩn khỏi list, log đúng một lần, cleanup có retry | Confirmation thuộc FE |
| 5. Gỡ cover | Cover null, attachment còn nguyên | Chưa kiểm Kanban UI |
| 6. Vượt giới hạn | 413 tại parser; đúng 10 MiB được nhận | Dùng MiB theo quyết định mặc định |
| 7. MIME sai | 415 cho EXE/BAT, signature/MIME/extension không khớp | Chưa có antivirus/decoder |
| 8. Observer | Chỉ đọc, mọi write trả 403 | UI ẩn/vô hiệu nút chưa kiểm |
| 9. Guest | 403, không cấp metadata/URL, không thay đổi dữ liệu | Chưa đăng nhập nhận 401 |

Không tuyên bố đã kiểm thử UI thumbnail, confirmation hoặc quy tắc view.

Edge cases đã chạy: thiếu/rỗng/nhiều file, MIME header/extension/signature sai, filename traversal/controls/HTML/quá dài/Unicode/trùng tên, cross-card, PDF/deleted/missing cover, concurrent set/delete, uploader bị xóa, mất quyền Board, storage upload/delete lỗi, Activity Log failure rollback metadata, bù trừ lỗi và retry bền vững, URL local tamper/expiry và bytes/header qua HTTP loopback thật.

Review bổ sung 24/11:

- Đã tái hiện RED rồi sửa ba ca cleanup: lịch xóa cũ vẫn trỏ attachment sống; deadlock metadata/object giữa worker và Card cascade; dấu cleanup metadata chưa được phục hồi khi gián đoạn sau object commit. Các ca này đã GREEN trên PostgreSQL tạm.
- Đã tái hiện RED rồi siết URL local (origin, biểu diễn chữ ký, TTL) và che nội dung response Supabase không phải JSON. HTTP mock kiểm tra thêm xóa lặp và lỗi mạng, không gọi Supabase thật.
- Test bổ sung đã pass: mất ACK COMMIT không xóa upload đã commit; Activity Log xóa lỗi rollback cover/metadata/lịch cleanup; hai worker không dọn cùng object, bỏ qua reservation đang khóa; RLS thực sự ẩn dữ liệu với role không đặc quyền dù có SELECT grant; cleanup không chồng sweep và drain trước Pool.close.
- User đã duyệt sửa riêng setup `comment-mention.postgres.test.ts`: dùng migration baseline đầy đủ thay vì tạo từng bảng từ schema có FK vòng. Không đổi assertion/nghiệp vụ PBI-049; launcher regression đã pass 17 mention + 1 legacy comment.

## File thêm/sửa

Tổng cộng **25 file: 16 file mới và 9 file sửa**; tất cả chưa commit/stage. Không có thay đổi source Frontend hoặc BDD.

Thêm:

- `apps/api/drizzle/0014_card_attachments.sql`
- `apps/api/src/attachments/contracts.ts`
- `apps/api/src/attachments/validation.ts`
- `apps/api/src/attachments/storage.ts`
- `apps/api/src/attachments/repository.ts`
- `apps/api/src/attachments/service.ts`
- `apps/api/src/attachments/routes.ts`
- `apps/api/src/attachments/runtime.ts`
- `apps/api/scripts/test-pbi046-local.ts`
- `apps/api/tests/attachments.test.ts`
- `apps/api/tests/attachments.local-http.test.ts`
- `apps/api/tests/attachments.guard.test.ts`
- `apps/api/tests/attachments.runtime.test.ts`
- `apps/api/tests/attachments.postgres.test.ts`
- `apps/api/tests/pbi046-disposable-guard.ts`
- `docs/pbi-046-attachment-cover-be-handoff.md`

Sửa:

- `apps/api/index.ts` — wiring storage/service/cleanup lifecycle.
- `apps/api/src/app.ts` — DI/routes và giới hạn tham số đủ cho capability URL có chữ ký.
- `apps/api/src/db/schema.ts` — đồng bộ bảng/cột/index/RLS attachment.
- `apps/api/src/activities/activity.contracts.ts` — hai loại Activity mới.
- `apps/api/src/cards/card-list.ts` — cover metadata cho danh sách Card.
- `apps/api/tests/comment-mention.postgres.test.ts` — chỉ setup schema PostgreSQL, theo phê duyệt của user; giữ nguyên assertion.
- `apps/api/package.json`, `apps/api/tsconfig.scripts.json` — multipart dependency và launcher kiểm thử.
- `pnpm-lock.yaml` — lock dependency.

## Việc cần chốt trước tích hợp/rollout

- **BA/Lead + FE:** mâu thuẫn cover Kanban/List giữa BDD và issue. Backend trả metadata cho mọi view, không tự sửa AC hoặc UI.
- **FE:** mở enum Activity Log để nhận hai action attachment mới trước khi tích hợp. Không nên rollout riêng BE và tuyên bố UI Activity Log tương thích hoàn toàn khi FE chưa cập nhật.
- **BA:** mặc định PDF/PNG/JPEG và giới hạn 10 MiB, bao gồm đúng giới hạn; mở rộng MIME cần thêm nhận diện signature/extension, DB check và test, không chỉ thêm chuỗi config.
- **Vận hành:** review/apply migration và kiểm chứng bucket Supabase private trên môi trường an toàn được cấp. Không có triển khai database chung trong phiên này.
- **QA/FE:** xử lý hai lỗi test UI tái hiện ở lệnh chuẩn; frontend chạy tuần tự pass nhưng lệnh kiểm chứng toàn repo hiện còn exit 1. Review backend cục bộ đã đạt; chưa tuyên bố toàn bộ yêu cầu end-to-end hoặc gate toàn repo đạt.
- Avatar giữ nguyên data URL trong DB. Không thêm RabbitMQ/Firebase, thumbnail pipeline, email hoặc thay auth.
