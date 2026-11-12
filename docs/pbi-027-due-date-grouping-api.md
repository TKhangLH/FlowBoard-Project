# PBI-027 — Gom nhóm thẻ theo hạn chót (backend)

## Contract

```http
GET /api/boards/:boardId/cards?groupBy=dueDate&timeZone=Asia%2FHo_Chi_Minh
Authorization: Bearer <access token>
```

FE lấy `timeZone` bằng `Intl.DateTimeFormat().resolvedOptions().timeZone`. Backend bắt buộc tên múi giờ IANA hợp lệ khi `groupBy=dueDate`; chấp nhận `UTC`, không chấp nhận offset số như `+07:00`. Không có múi giờ mặc định cho chế độ này. Chuỗi rỗng, tên không hợp lệ, query lặp thành mảng, tham số lạ và query sai quy tắc hiện có trả **400 VALIDATION_ERROR** trước khi truy vấn cards. Nếu truyền `timeZone` ở chế độ khác, giá trị vẫn được kiểm tra nhưng không ảnh hưởng kết quả.

Response giữ `{ data: { cards, nextOffset } }` và danh sách thẻ phẳng. Giữ đủ trường hiện có: `id`, `title`, `listId`, `listTitle`, `position`, `dueDate`, `assignees`, `labels`. **Chỉ khi `groupBy=dueDate`** mới thêm `dueDateGroup` với một trong năm giá trị bên dưới. Không đổi endpoint hoặc DTO PATCH.

Ví dụ một phần tử trong `data.cards`:

```json
{
  "id": "10000000-0000-4000-8000-000000000001",
  "title": "Synthetic card",
  "listId": "20000000-0000-4000-8000-000000000001",
  "listTitle": "Done",
  "position": "a0",
  "dueDate": null,
  "assignees": [],
  "labels": [],
  "dueDateGroup": "no_due_date"
}
```

Admin, Member và Observer của board đều được đọc. Thiếu xác thực trả 401; không thuộc board trả 403. Giữ `Cache-Control: no-store`. Board trống hoặc không khớp bộ lọc trả `cards: []`, `nextOffset: null`.

## Ngày, tuần và Done

Các mốc đều theo `timeZone` từ trình duyệt và thời điểm hiện tại backend chụp một lần cho mỗi request. Tuần bắt đầu **thứ Hai**. Khoảng thời gian bao gồm đầu, không bao gồm cuối:

| Thứ tự | `dueDateGroup` | Điều kiện |
| --- | --- | --- |
| 1 | `overdue` | Hạn chót trước đầu hôm nay. |
| 2 | `today` | Từ đầu hôm nay đến trước đầu ngày mai. |
| 3 | `this_week` | Từ đầu ngày mai đến trước đầu thứ Hai tuần kế tiếp. |
| 4 | `later` | Từ đầu thứ Hai tuần kế tiếp trở đi, kể cả tương lai xa. |
| 5 | `no_due_date` | `dueDate IS NULL`. |

Mỗi thẻ thuộc đúng một nhóm. Chủ nhật: ngày mai đã là thứ Hai tuần kế tiếp nên `this_week` rỗng. Hạn chót đúng đầu hôm nay thuộc `today`, đúng đầu ngày mai thuộc `this_week` (hoặc `later` nếu hôm nay là Chủ nhật), đúng đầu tuần kế tiếp thuộc `later`.

Phân nhóm áp dụng cho **tất cả list, kể cả Done/Hoàn thành**. Không tự lọc Done. Khi không truyền `listId`, nhóm có thể chứa thẻ từ nhiều list; khi truyền `listId`, bộ lọc này vẫn được áp dụng.

`dueDateFilter=overdue` giữ nguyên nghĩa cũ: `dueDate < NOW()` và loại list có `lower(btrim(title))` là `done` hoặc `hoàn thành`. Vì vậy thẻ có giờ hạn chót sớm hơn hiện tại nhưng vẫn trong hôm nay thuộc nhóm `today`, dù có thể khớp bộ lọc `overdue`. `upcoming` vẫn dùng `dueDate >= NOW()`. Không đồng nhất bộ lọc này với nhóm `overdue`.

SQL chuyển `timestamptz` sang lịch địa phương bằng `AT TIME ZONE` với query parameter; `date_trunc('day'/'week', ...)` tính mốc địa phương. Không nối trực tiếp múi giờ vào SQL, không dùng múi giờ session/server, không cộng cố định 24 giờ vào thời điểm UTC. Do đó ngày đổi DST có thể dài 23 hoặc 25 giờ. Runtime Node/ICU và PostgreSQL cần bộ dữ liệu IANA hỗ trợ cùng tên múi giờ trình duyệt gửi.

## Sắp xếp, bộ lọc và phân trang

SQL tính nhóm rồi xếp theo `overdue → today → this_week → later → no_due_date` trước `LIMIT/OFFSET`. Không lọc, phân nhóm hoặc sắp xếp lại sau phân trang. Chỉ cắt dòng dư `limit + 1` để giữ cơ chế `nextOffset` cũ.

Trong mỗi nhóm:

- Có `sortBy=title`: `lower(title)` theo `sortDirection` (`asc` mặc định).
- Có `sortBy=dueDate`: hạn chót theo chiều yêu cầu, `NULLS LAST` cho cả hai chiều.
- Không có `sortBy`: giữ thứ tự Kanban trong nhóm (`l.position`, `l.id`).
- Cuối cùng luôn phá hòa bằng `c.position COLLATE "C"`, `c.id` để ổn định thứ tự.

Tất cả bộ lọc `listId`, `assigneeId` (kể cả `unassigned`), `labelId` (kể cả `unlabeled`), `dueDateFilter`, `start/end` vẫn kết hợp **AND** trước phân trang. `sortDirection` vẫn phải đi cùng `sortBy`.

`limit` mặc định 50, từ 1–100; `offset` mặc định 0. Dùng `nextOffset` cho trang tiếp theo và giữ nguyên query (bao gồm `timeZone`). Một nhóm có thể trải qua nhiều trang; nhóm không có thẻ không tạo phần tử giả trong response. Dừng khi `nextOffset=null`. Mốc ngày được tính lại theo mỗi request; offset không bảo đảm snapshot khi đổi ngày, sửa thẻ hoặc đổi bộ lọc. Khi đó FE nên tải lại từ offset 0.

Không truyền `groupBy` hoặc dùng `groupBy=list` giữ hành vi và response cũ, không có `dueDateGroup`.

## Hướng dẫn FE: kéo vào Today

Tái sử dụng `PATCH /api/cards/:id/due-date`; chỉ Admin/Member được sửa, Observer vẫn nhận 403. **Task này không sửa FE.**

Với múi giờ trình duyệt hiện hành, JavaScript `Date.setHours` dùng đúng múi giờ mà `Intl` trả về:

```ts
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const query = new URLSearchParams({ groupBy: 'dueDate', timeZone });
// GET `/api/boards/${boardId}/cards?${query}` với xác thực hiện có.

const todayEnd = new Date();
todayEnd.setHours(23, 59, 59, 999);
const payload = { dueDate: todayEnd.toISOString() };
// PATCH `/api/cards/${cardId}/due-date` với JSON payload và xác thực hiện có.
```

Tính `todayEnd` lúc thả thẻ; không dùng `setUTCHours`, không lấy cuối ngày UTC và không cộng 24 giờ. Ví dụ ngày 13/11/2026 ở `Asia/Ho_Chi_Minh`: `23:59:59.999` tương ứng `2026-11-13T16:59:59.999Z`. Nếu FE cho chọn múi giờ khác trình duyệt trong tương lai, cần phép toán lịch theo múi giờ được chọn thay cho `Date.setHours`.

API hiện có parse ISO thành `Date`, truyền thời điểm đó bằng SQL parameter vào cột `timestamptz` và trả ISO UTC; không làm tròn về ngày/phút/giây. Test route mới xác nhận `.999` qua repository mock. Suite PostgreSQL riêng đã kiểm chứng PATCH thật → giá trị lưu giữ nguyên `.999` → GET nhóm `today` trên PostgreSQL 18.7 trong database cô lập.

Sau PATCH thành công, FE tải lại các trang đang hiển thị với cùng bộ lọc/múi giờ từ offset 0 vì nhóm và vị trí có thể thay đổi. Giữ xử lý lỗi hiện có. `dueDateGroup` là trường đọc, không gửi lên PATCH. Nếu thao tác đi qua nửa đêm, tải lại theo ngày mới.

## Kiểm thử và cách tái chạy

Từ thư mục `apps/api`:

```sh
pnpm exec vitest run tests/card.list.test.ts tests/card.due-date.test.ts
pnpm typecheck
pnpm lint
pnpm run test:pbi027:local
```

Lệnh cuối dùng launcher disposable sẵn có với tùy chọn `--pbi027`: cluster mới trong thư mục tạm, bind loopback, database tên UUID, kiểm tra danh tính cluster và marker trước khi chạy **chỉ** suite PBI-027. Không chạy suite card-creation có migration. Kết thúc thì dừng cluster và xóa thư mục tạm đã kiểm tra phạm vi. Cần có binary PostgreSQL cục bộ; không tự tải/cài đặt PostgreSQL. Có thể chỉ định thư mục binary (sau khi compile script):

```sh
node .cache/script-tools/scripts/test-pbi011-local.js /absolute/path/to/postgresql/bin --pbi027
```

Không dùng URL/mật khẩu/database thật để chạy test, không nạp `.env`. Launcher chỉ truyền các biến dành riêng cho database disposable; suite không dùng `DATABASE_URL` hoặc `PG*`. Nếu thiếu `CARD_DISPOSABLE_ID`, suite PostgreSQL được **skip**, không coi là pass kiểm chứng DB. Nếu cấu hình disposable được cung cấp nhưng không hợp lệ, suite phải fail.

Phân biệt bằng chứng:

- `card.list.test.ts`: HTTP/authorization/validation, DTO và SQL parameters/order/filter/paging với mock; **không thực thi SQL**.
- `card.due-date.test.ts`: PATCH bảo toàn millisecond đến repository mock; **không chứng minh lưu DB**.
- `card.list.due-date.postgres.test.ts`: thực thi reader SQL và PATCH repository thật trên PostgreSQL, bảng tạm và dữ liệu tổng hợp. Bao phủ năm nhóm, board trống/null/tương lai xa, ranh giới ngày/tuần, Chủ nhật/thứ Hai, cùng UTC khác múi giờ, session timezone khác, New York DST 23/25 giờ, filter AND, sort/paging ổn định, quyền và regression mặc định/list. Fixture có các kiểu cột cần cho query, không kiểm tra migration hoặc toàn bộ constraint schema production.

Fallback khi PowerShell chặn `pnpm.ps1`: dùng `pnpm.cmd`. Nếu pnpm exec vẫn lỗi, chạy công cụ đã cài qua Node:

```sh
node node_modules/vitest/vitest.mjs run tests/card.list.test.ts tests/card.due-date.test.ts tests/card.list.due-date.postgres.test.ts
node node_modules/typescript/bin/tsc --noEmit
node ../../node_modules/oxlint/bin/oxlint index.ts src scripts tests vitest.config.ts
node node_modules/typescript/bin/tsc -p tsconfig.scripts.json
node .cache/script-tools/scripts/test-pbi011-local.js --pbi027
```

## Kết quả kiểm tra ban đầu

Nhánh `feature/PBI-027-gom-nhom-be`, working tree ban đầu sạch. Dùng Node 24.19.0, Vitest 3.2.7, TypeScript 5.9.3 và oxlint 1.90.0 đã cài tại repo. `pnpm.ps1` bị PowerShell ExecutionPolicy chặn; `pnpm.cmd` chạy được nhưng `pnpm exec vitest --version` thất bại với `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`. Shim Vitest cục bộ và CLI qua Node hoạt động, nên dùng các lệnh Node phía trên, không cài thêm dependency.

| Kiểm tra | Kết quả |
| --- | --- |
| Card list + due-date route (SQL/repository mock) | 69 pass. |
| Regression API theo cùng danh sách exclude của script `test` hiện có | 676 pass, 1 fail, 34 skip (trong đó 30 test PostgreSQL PBI-027). |
| Chạy riêng suite activity integration sau failure | 5 pass; không sửa code/test cũ. |
| `tsc --noEmit` toàn API | Pass. |
| `tsc -p tsconfig.scripts.json` | Pass, gồm launcher. |
| oxlint trên `index.ts src scripts tests vitest.config.ts` | Exit 0; 4 cảnh báo có sẵn ngoài PBI-027. |
| `git diff --check` | Pass. |
| Launcher `--pbi027` lần đầu | Dừng ở `initdb`, `ENOENT`: chưa tìm thấy PostgreSQL binary tại vị trí mặc định ở lần kiểm tra này. Thư mục tạm đã được dọn. Kết quả PostgreSQL mới nằm ở phần tiếp theo. |

Failure regression nằm tại [activity.routes.integration.test.ts](../apps/api/tests/activity.routes.integration.test.ts), Scenario 6, kỳ vọng `CARD_DUE_DATE_UPDATED` đứng đầu nhưng nhận `CARD_MOVED`. Fixture gọi `advanceTime`, trong khi [activity memory repository](../apps/api/src/activities/activity.repository.ts) tạo log bằng `new Date()` khi route không truyền `createdAt`, rồi chỉ sort theo millisecond. Hai log có thể trùng thời điểm và giữ thứ tự chèn. Chạy lại riêng pass cho thấy kết quả không ổn định. Giữ nguyên phần PBI-019, chờ duyệt trước khi sửa test hoặc logic liên quan; không coi toàn bộ regression là xanh.

## Kiểm chứng PostgreSQL sau khi sửa dữ liệu test được duyệt

Đã đổi duy nhất dữ liệu `dueDate` trong ca “cùng UTC nhưng khác múi giờ và không phụ thuộc TimeZone của session PostgreSQL” từ `2026-11-13T06:00:00Z` sang `2026-11-13T09:00:00Z`, giữ `now=2026-11-13T01:00:00Z`. Tại Los Angeles, now là 12/11 lúc 17:00; hạn chót mới là 13/11 lúc 01:00 nên thuộc `this_week`. Dữ liệu cũ là 12/11 lúc 22:00, vẫn trong hôm nay. Giữ nguyên assertion UTC=`today`, Los Angeles=`this_week` cả trước và sau khi đổi timezone session sang `Pacific/Auckland`. Không sửa logic production, không nới assertion hoặc thêm skip.

Chạy từ `apps/api`:

```sh
node node_modules/typescript/bin/tsc -p tsconfig.scripts.json
node .cache/script-tools/scripts/test-pbi011-local.js "C:/Program Files/PostgreSQL/18/bin" --pbi027
```

| Kiểm tra mới | Kết quả |
| --- | --- |
| Compile launcher | Exit 0. |
| PostgreSQL thực tế | PostgreSQL 18.7; loopback guard và danh tính cluster đã được launcher xác nhận. |
| Suite PostgreSQL PBI-027 | **30/30 pass, 0 fail, 0 skip**, 1 file pass; launcher exit 0. |
| Dọn database test | Launcher xác nhận cluster đã dừng và thư mục tạm đã được xóa. |

Lần chạy trong sandbox gặp lỗi `pg_ctl: could not create restricted token` (code 87) và đã dọn thư mục tạm. Chạy lại cùng launcher ngoài sandbox qua cơ chế cấp quyền cho kết quả pass nêu trên. Chỉ dùng cluster/database disposable, bảng tạm và dữ liệu tổng hợp; không nạp cấu hình hoặc kết nối database thật.

Đây là bằng chứng thực thi SQL và PATCH repository trên PostgreSQL, bao gồm ranh giới ngày/tuần, Chủ nhật, DST, timezone session, sort/filter/pagination và quyền trong suite. Kết quả SQL/repository mock được ghi riêng ở phần kiểm tra ban đầu.

**Giới hạn còn lại:** Không chạy lại toàn bộ regression API trong lượt hoàn thiện này; vẫn giữ kết quả trước đó **676 pass, 1 fail, 34 skip** và failure PBI-019 nêu trên, không coi toàn bộ regression là xanh. Chưa chạy migration hoặc kiểm tra toàn bộ constraint schema production. Không sửa FE, triển khai PBI-030, commit/push/tạo PR hoặc đổi nhánh.
