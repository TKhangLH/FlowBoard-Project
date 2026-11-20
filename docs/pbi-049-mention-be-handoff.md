# PBI-049 — Backend @mention: bàn giao FE và kiểm chứng

Ngày: 20/11/2026. Nhánh: `feature/PBI-049-mention-be`. Chưa commit/push/PR.

## Nguồn yêu cầu và quyết định

- Nguồn nghiệp vụ: `docs/features/comment_mention.feature` (9 scenario).
- Đã đối chiếu module `src/comments`, auth Fastify, schema hiện hành, migration và regression comments trước khi sửa.
- File đính kèm `PBI-041_Codex_input.md` thực tế mô tả hạ tầng email PBI-041. Các đề xuất queue/SMTP và chỉ dẫn thao tác nhánh trong file đó không phải yêu cầu PBI-049.
- Chủ nhiệm đã xác nhận: giữ RBAC hiện hành, Observer không được tạo/sửa bình luận, trả 403. Không sửa BDD. Scenario 8 của mention yêu cầu lưu văn bản thuần cho Observer mâu thuẫn RBAC: **cần BA/Lead xác nhận**, không tuyên bố đạt nguyên văn scenario này.
- Không triển khai thông báo PBI-050, không gửi email/in-app notification, không đọc `.env`, không kết nối hoặc thay đổi Supabase. Chỉ chạy migration trên cluster PostgreSQL mới, tạm, loopback, dữ liệu giả.

## API Contract

Giữ authentication, response envelope, HTTP status và bốn endpoint bình luận hiện có. Các ví dụ bên dưới là trường `data` trong envelope chuẩn `{ data, message? }` của ứng dụng; lỗi có dạng `{ error: { code, message, details? } }` theo normalizer hiện có.

### Gợi ý thành viên

`GET /api/cards/:cardId/mention-suggestions?q=Trần`

- Bearer token hợp lệ; caller phải là Admin/Member của Board chứa thẻ.
- Observer và người ngoài Board: 403. Chưa đăng nhập: 401. UUID/query sai: 400. Thẻ không tồn tại: 404.
- `q` tùy chọn, mặc định chuỗi rỗng; trim, tối đa 100 ký tự. Không gửi dấu `@` trong `q`.
- Tìm substring không phân biệt hoa/thường, giữ phân biệt dấu; `%`, `_` là ký tự thường, không phải wildcard SQL.
- Tối đa 50 thành viên, sắp theo tên rồi ID; lọc theo query trước giới hạn. Không có kết quả: `data: []`.
- Chỉ trả thành viên hiện tại của Board, bao gồm chính caller và Observer làm người nhận mention. Không trả email hay dữ liệu người ngoài Board.
- Response: `data: [{ id: "<UUID>", fullName: "Trần Thị B" }]`.
- FE phụ trách dropdown, thông báo không tìm thấy, chọn bằng chuột/Enter, debounce và hủy response cũ.

### Tạo và chỉnh sửa

`POST /api/cards/:cardId/comments` → 201.

`PATCH /api/comments/:id` → 200; chỉ tác giả được sửa.

Request cũ `{ "content": "Bình luận thuần" }` tiếp tục hợp lệ. Request mở rộng:

```json
{
  "content": "Cần @Trần Thị B kiểm tra.",
  "mentions": [
    { "userId": "00000000-0000-4000-8000-000000000001", "start": 4, "end": 15 }
  ]
}
```

- `content` vẫn trim và giới hạn 1–2000 đơn vị UTF-16 như API cũ.
- `mentions` tùy chọn, tối đa 100 vị trí. Mỗi vị trí gồm chính xác `userId: UUID | null`, `start`, `end` là số nguyên không âm.
- Tính vị trí trên **content đã trim**, dùng UTF-16 của JavaScript: `[start, end)`, bao gồm dấu `@`, không bao gồm ký tự ở `end`. Ví dụ `@Trần Thị B` dài 11; `😀 @Trần Thị B` có mention `[3,14)`.
- Các vị trí không được chồng nhau, phải nằm trong content, bắt đầu bằng `@`, có tên không rỗng. Backend sắp thứ tự vị trí tăng dần. Tên selection không chứa xuống dòng hay `<`/`>`.
- Nếu userId là thành viên hiện tại, phần tên trong content phải khớp `fullName` từ gợi ý; giả mạo tên/ID hoặc offset sai trả 400 và rollback cả bình luận lẫn mention.
- Nếu selection trỏ người không còn trong Board hoặc không tồn tại, lưu snapshot văn bản với `userId: null`, `isActive: false`; không tra cứu danh tính ngoài Board. `userId: null` cho phép FE giữ token không còn khả dụng.
- Khi **không gửi** `mentions`: tự nhận diện tên đầy đủ, phân biệt hoa/thường, của thành viên hiện tại; ưu tiên tên dài, tránh email/tiền tố tên. Tên trùng nhau không tự gán ID. Khi PATCH, giữ snapshot mention cũ của người đã rời/xóa nếu tên đó vẫn xuất hiện.
- Khi **có gửi** `mentions`: danh sách này là toàn bộ selection mới, thay thế danh sách trước đó. `mentions: []` xóa toàn bộ metadata mention dù content còn dấu `@`.
- FE nên luôn gửi selection tường minh từ dropdown: chính xác với người trùng tên, tránh tự suy luận ranh giới tên từ văn bản tự do. Với chuỗi `@Người dùng đã rời` chưa từng được lưu, gửi selection để hiển thị token bất hoạt; Backend không đoán ranh giới một tên không biết giữa câu văn.

Response giữ nguyên các trường `id`, `cardId`, `content`, `isEdited`, `createdAt`, `updatedAt`, `author` và thêm:

```json
{
  "content": "Cần @Trần Thị B kiểm tra.",
  "contentHtml": "Cần @Trần Thị B kiểm tra.",
  "mentions": [
    {
      "userId": "00000000-0000-4000-8000-000000000001",
      "displayName": "Trần Thị B",
      "start": 4,
      "end": 15,
      "isActive": true
    }
  ]
}
```

### Đọc và xóa

- `GET /api/cards/:cardId/comments`: trả các trường thêm như trên; bình luận cũ chưa có metadata trả `mentions: []`. Observer vẫn được đọc.
- Trạng thái `isActive` khi đọc được tính theo membership hiện tại, không tin snapshot từ request. Thành viên rời Board giữ ID lịch sử và tên snapshot nhưng `isActive: false`. Xóa tài khoản đặt ID về null, giữ tên snapshot.
- `DELETE /api/comments/:id`: giữ quyền tác giả/Admin và response cũ; FK xóa mention cùng bình luận. Xóa thẻ/Board cũng cascade theo quan hệ hiện hành.

### XSS và hiển thị

- `content` là **plain text**, giữ nguyên contract cũ; không chèn trực tiếp vào HTML. `displayName` cũng là plain text không tin cậy.
- `contentHtml` escape `&`, `<`, `>`, `"`, `'`. Ví dụ `<script>` thành `&lt;script&gt;`; không thực thi script, không trả rich HTML từ input.
- FE nên chia `content` bằng vị trí mention và render text nodes trong React, bọc mention bằng component; dùng `isActive: false` để tô xám, bỏ link. Không dùng offset của content để cắt `contentHtml` vì escape làm thay đổi độ dài.
- Không đưa `content`, `displayName` vào `dangerouslySetInnerHTML`. Nếu dùng `contentHtml`, dùng nguyên kết quả đã escape và không decode rồi chèn HTML lần nữa.
- Backend test chứng minh encoding và metadata; kiểm chứng tương tác UI và JavaScript trong trình duyệt thuộc FE, chưa thực hiện trong PBI này.

## Lưu trữ, migration và thông báo

- Thêm `apps/api/drizzle/0012_comment_mentions.sql` và schema Drizzle `commentMentions`.
- Một hàng cho mỗi `(comment_id, target_key)`, chứa userId, tên snapshot và mảng JSONB vị trí. Nhắc lại một người vẫn chỉ một hàng; DTO tách ra các vị trí để FE tô nổi bật.
- FK comment `ON DELETE CASCADE`; user `ON DELETE SET NULL`. Index user_id; constraint mảng vị trí không rỗng.
- Create/update bình luận và thay thế mention chạy cùng transaction; lỗi validation/SQL rollback toàn bộ. Giữ lock bình luận hiện có, khóa chia sẻ membership trong lúc resolve để thao tác rời Board và lưu mention không xen ngang.
- Đọc mention bằng một query theo batch comment IDs, gom Map theo comment; không phát sinh query cho từng bình luận.
- Migration chỉ tạo bảng/index mới, không sửa bình luận cũ và không tự backfill. Chưa áp dụng lên môi trường dùng chung.
- Quy trình `db:migrate` hiện tại là reconciliation baseline; journal Drizzle còn ở lịch sử 0005, các migration cộng thêm 0006–0011 đang nằm ngoài journal. PBI-049 theo cách cộng thêm này, không viết lại lịch sử hoặc tự đăng ký các migration không liên quan. Operator cần review/apply SQL mới sau khi `card_comments` tồn tại, trước khi deploy code mới. Không dùng `db:push` hoặc baseline reconciliation để giả định SQL 0012 đã được áp dụng.
- Rollback ứng dụng nên giữ bảng cộng thêm; nếu quyết định xóa bảng để rollback schema, phải duyệt riêng vì mất metadata mention. Không có thao tác rollback schema tự động.
- `notificationRecipients(mentions, actorId)` chỉ là hàm policy được test: unique userId, loại actor và token bất hoạt. **Chưa có dispatcher/hook/queue thông báo**. PBI-050 phải kiểm tra quyền/membership/cài đặt lại ở thời điểm gửi; không coi snapshot DTO là ủy quyền gửi.

## Ma trận 9 BDD

| Scenario | Backend đã kiểm chứng | Phần ngoài phạm vi / khác biệt |
| --- | --- | --- |
| 1. Gợi ý | Membership, lọc tên tiếng Việt, empty query | Dropdown/Enter/màu thuộc FE |
| 2. Tạo | Ghi comment + userId và vị trí, đọc lại, loại actor khỏi recipient policy | Thông báo có điều kiện PBI-050 chưa triển khai |
| 3. Sửa | Giữ/thêm/xóa mention, replace atomically, concurrent edits nhất quán | UI lưu thuộc FE |
| 4. Xóa | Xóa comment và cascade metadata | Xác nhận xóa thuộc FE |
| 5. Không tìm thấy | Trả mảng rỗng | Thông báo empty state thuộc FE |
| 6. Lặp một người | Một hàng đích, nhiều vị trí, một recipient | Tô nổi bật từng vị trí thuộc FE |
| 7. Người rời/xóa | Snapshot bất hoạt, không recipient, giữ qua đọc/sửa | Selection tường minh cho người không xác định từ đầu |
| 8. Observer | Gợi ý/ghi trả 403, không tạo metadata | **Khác BDD lưu plain text; chủ nhiệm duyệt giữ RBAC. BA/Lead cần xác nhận** |
| 9. XSS | Plain text + HTML encoding an toàn, giữ mention | Chưa chạy browser E2E; FE phải render theo contract |

## Kiểm chứng và rủi ro còn lại

| Lệnh / phạm vi | Kết quả thực tế |
| --- | --- |
| `pnpm.cmd --filter @flowboard/api test --reporter=json --outputFile=.cache/pbi049-api-results.json` | 805 đạt, 0 lỗi, 75 bỏ qua theo cấu hình môi trường; inventory 880 test |
| `pnpm.cmd --filter @flowboard/api test:pbi049:local` | PostgreSQL 18.6: 17/17 mention + 1/1 regression bình luận cũ; cluster đã dừng và thư mục tạm được dọn |
| Unit mention + regression HTTP comments | 24/24 đạt; 8 unit mention nằm trong 805 test Backend ở trên |
| `pnpm.cmd typecheck` | Đạt cả API và web |
| `pnpm.cmd lint` | Exit 0; 4 warning API và 7 warning FE trong file không thay đổi |
| `pnpm.cmd build` | Đạt cả API và web; FE cảnh báo chunk lớn và dynamic import không tách chunk |
| Kiểm tra API sau tối ưu cuối | Typecheck/lint/build đạt; toàn bộ API regression và PostgreSQL nêu trên chạy trên code đã tối ưu |
| `pnpm.cmd --filter web test` lần đầu chạy đồng thời nhiều kiểm tra | 743 đạt, 4 lỗi ở `CardChecklists.test.tsx`; sau đó chạy riêng file này 11/11 đạt |
| `pnpm.cmd --filter web test --no-file-parallelism --reporter=json --outputFile=.cache/pbi049-web-results.json` | Lần chạy lại toàn bộ FE: **747/747 đạt, 0 lỗi, 0 skip**; không sửa source/test FE |
| `git diff --check` | Đạt |

75 test skip của lệnh API thông thường không được tính là đạt; launcher riêng đã chạy thật 17 test mention và 1 test comments trong nhóm đó. Các test DB/SMTP khác không có cấu hình cô lập tương ứng tiếp tục chưa được chạy. Không suy diễn kết quả SMTP hoặc database dùng chung từ regression unit.

Report JSON cục bộ (không đưa vào commit): `apps/api/.cache/pbi049-api-results.json`, `apps/web/.cache/pbi049-checklists-results.json`, `apps/web/.cache/pbi049-web-results.json`.

Phân tích 4 lỗi FE lần đầu: đều là chờ phần tử checklist không xuất hiện trong thời gian chờ khi chạy đồng thời nhiều bộ kiểm tra. File đó chạy riêng 11/11 đạt, toàn FE tuần tự 747/747 đạt. Lỗi không tái hiện sau khi giảm cạnh tranh tài nguyên; đây là dấu hiệu timing/flakiness, chưa đủ bằng chứng kết luận nguyên nhân gốc hoặc cam kết không tái diễn trên CI. Không sửa FE hoặc nới timeout test để làm xanh.

- TDD RED ban đầu: thiếu module mention. Sau triển khai parser, 3 test do chính người triển khai tính sai offset; đã giải thích và chỉ sửa offset sau khi chủ nhiệm duyệt. Giữ nguyên test cố tình sai offset. Không sửa test có sẵn hoặc BDD.
- PostgreSQL: launcher mới tạo cluster ở thư mục tạm, port loopback ngẫu nhiên, xác minh data directory/cluster/user/port/marker; child process chỉ nhận allowlist biến hệ thống, không kế thừa cấu hình DB/credentials/dotenv; dừng và kiểm tra phạm vi trước khi dọn thư mục.
- Môi trường sandbox ban đầu chặn `pg_ctl` (restricted token error 87); chạy lại qua quyền thực thi được duyệt. Không thay đổi sandbox hoặc cấu hình PostgreSQL đang dùng.
- Chưa test tải lớn, chưa kiểm chứng migration trên bản sao schema Supabase, chưa có FE mention E2E. Gợi ý giới hạn 50 kết quả, không có cursor; FE tiếp tục nhập để lọc khi Board lớn.
- Kết quả tìm tiếng Việt không bỏ dấu; PostgreSQL locale/collation ảnh hưởng sắp tên và case folding, không cam kết tìm không dấu.

## Danh sách file thay đổi

Chỉ Backend và tài liệu; không thay đổi source/test/config Frontend hoặc BDD hiện hành.

| File | Thay đổi |
| --- | --- |
| `apps/api/src/comments/mention.ts` | Resolver, DTO vị trí, encoding HTML, policy recipient tương lai |
| `apps/api/src/comments/comment.contracts.ts` | Contract mention mở rộng tương thích |
| `apps/api/src/comments/comment.schema.ts` | Zod selection/query validation |
| `apps/api/src/comments/comment.service.ts` | Chuyển tiếp selections và gợi ý qua service |
| `apps/api/src/comments/comment.routes.ts` | Endpoint gợi ý và body mở rộng |
| `apps/api/src/comments/comment.repository.ts` | Persistence transaction, snapshot và batch read |
| `apps/api/src/db/schema.ts` | Bảng Drizzle mention |
| `apps/api/drizzle/0012_comment_mentions.sql` | SQL cộng thêm, FK/check/index |
| `apps/api/tests/comment-mention.test.ts` | 8 unit test |
| `apps/api/tests/comment-mention.postgres.test.ts` | 17 API/SQL test trên PostgreSQL thật |
| `apps/api/tests/pbi049-disposable-guard.ts` | Guard bắt buộc cluster dùng một lần |
| `apps/api/scripts/test-pbi049-local.ts` | Launcher cô lập + regression PostgreSQL comments cũ |
| `apps/api/package.json` | Lệnh test local PBI-049 |
| `apps/api/tsconfig.scripts.json` | Compile launcher và guard |
| `docs/pbi-049-mention-be-handoff.md` | Contract, BDD, kiểm chứng và rủi ro |
