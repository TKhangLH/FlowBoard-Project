# PBI-047 — Backend Global Search

Ngày kiểm chứng: 24/11/2026. Nhánh: `feature/PBI-047-search-be`.
Chỉ triển khai backend; không thay đổi FE, BDD, quyền Board hoặc dữ liệu thật.
Chưa commit/push/PR; migration chỉ chạy trên PostgreSQL disposable.

## Quyết định đã chốt và source mapping

Người yêu cầu đã xác nhận trong phiên triển khai:

- D1: substring với PostgreSQL `unaccent` + `LIKE`, chưa triển khai FTS hoặc index tìm kiếm.
- D2: Board chỉ là kết quả độc lập khi tên Board khớp; Card luôn kèm Board/List context.
- D3: `type=all|board|card`, `page=1`, `limit=20`, tối đa 50; q 2–100 Unicode code points sau trim/NFC.
- `boardId` không tồn tại, không có quyền hoặc archived đều trả 200 với cùng trang rỗng.

| Source hiện hữu | Quy tắc được giữ |
| --- | --- |
| `src/routes/board.routes.ts`, `src/boards/board.service.ts` | API list Board yêu cầu Workspace membership |
| `src/boards/board.repository.ts` | Board membership theo userId, không phân biệt Admin/Member/Observer khi liệt kê |
| `src/db/schema.ts` | Card → List → Board; cả ba có `is_archived`; không có soft-delete khác trên ba bảng |
| `src/app.ts`, `src/tokens.ts` | Bearer/session hiện hữu, kiểm tra user tồn tại và auth version |
| `src/api-response.ts` | Success `{data}`, failure `{error:{code,message}}` |
| `docs/migration-reconciliation.md` | Journal hiện tại không phải lịch sử triển khai thống nhất; baseline reconciler không áp additive SQL |

Search dùng cả Workspace membership và Board membership bằng `EXISTS` trong SQL.
Không tự cấp quyền cho Workspace owner/admin, Guest, người được mời chưa tham gia hoặc tài khoản đã rời Board.
Không có loại Board public/Guest độc lập trong schema hiện tại. Observer có cả hai membership được tìm kiếm.
Test đối chiếu trực tiếp service list Board và search trên cùng dữ liệu giả.

## API Contract cho FE

```http
GET /api/search?q=thiet%20ke&type=all&page=1&limit=20
Authorization: Bearer <access_token>
```

| Query | Contract |
| --- | --- |
| `q` | Bắt buộc, trim + NFC, 2–100 Unicode code points; raw input tối đa 1000 UTF-16 code units; cấm NUL |
| `type` | `all` mặc định, hoặc `board`, `card` |
| `boardId` | UUID tùy chọn, lọc cả hai loại kết quả |
| `page` | Chuỗi số nguyên dương dạng thập phân, mặc định 1, tối đa 2147483647 |
| `limit` | Chuỗi số nguyên dương 1–50, mặc định 20; không clamp |

Offset `(page-1)*limit` tối đa 2147483647. Query key lạ, tham số lặp thành array,
số thực, exponential notation, chuỗi rỗng và giá trị ngoài giới hạn trả 400.
Input không hợp lệ không gọi search repository. Chưa đăng nhập trả 401 trước validation/search.

Response minh họa hoàn toàn bằng dữ liệu giả:

```json
{
  "data": {
    "items": [
      {
        "type": "card",
        "id": "11111111-1111-4111-8111-111111111111",
        "title": "Thiết kế Đăng nhập",
        "descriptionSnippet": "Phát triển API",
        "boardId": "22222222-2222-4222-8222-222222222222",
        "boardName": "Dự án FlowBoard",
        "listId": "33333333-3333-4333-8333-333333333333",
        "listName": "Cần làm"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

Board item có `type: "board"`, `name` thay cho `title`; `boardId=id`,
`boardName=name`, `descriptionSnippet/listId/listName=null`.
Card snippet là 200 ký tự đầu của mô tả gốc, hoặc null; không tạo HTML hoặc match highlight.
Tìm theo tên Board, title/description Card; không tìm theo tên List hay mô tả Board.
Giữ nguyên chuỗi gốc trong kết quả, kể cả dữ liệu lưu ở NFD.

Thứ tự: Board trước Card, sau đó tên/title đã chuẩn hóa không dấu theo collation C,
rồi UUID tăng dần. Không có relevance rank. Đây là một trang kết quả tổng cho cả hai loại.
Trang vượt cuối có `items:[]` nhưng giữ total thật; không có kết quả thì `totalPages:0`.
Mọi response search có `Cache-Control: no-store`.

| HTTP | Body/error |
| --- | --- |
| 200 | `{data:{items,pagination}}`, kể cả boardId ngoài quyền/không tồn tại/archived |
| 400 | `{error:{code:"VALIDATION_ERROR",message:"Tham số tìm kiếm không hợp lệ."}}` |
| 401 | Error envelope `UNAUTHENTICATED` từ auth hiện hữu |
| 500 | Error envelope `INTERNAL_ERROR`, thông báo chung, không lộ SQL/driver/query hoặc metadata riêng tư |

## Truy vấn và migration

`src/search/repository.ts` dùng Drizzle SQL binding; một statement gồm visible Boards,
UNION ALL, count và page, nên total/items cùng snapshot và không có N+1.
Lọc membership và archived trước count/LIMIT. Card nối qua List thực tế.
Escape `\`, `%`, `_` sau khi PostgreSQL chuẩn hóa query; `ESCAPE chr(92)` tường minh.
PostgreSQL chuẩn hóa cả dữ liệu và từ khóa bằng NFC → unaccent → lower;
lower sau unaccent cũng xử lý uppercase tiếng Việt trong cluster C locale.

`apps/api/drizzle/0015_global_search.sql` là SQL additive chưa có số trùng:

1. Tìm schema extension trong `pg_extension`; giữ nguyên vị trí nếu đã cài.
2. Nếu chưa có, tạo schema `extensions` nếu cần và cài `unaccent` tại đó.
3. Tạo/recreate `public.flowboard_search_normalize(text)`, gọi function và dictionary
   bằng schema thực; `STABLE`, `STRICT`, `SECURITY INVOKER` mặc định, search_path cố định `pg_catalog`.
4. Chạy lại an toàn; không tạo index, table hay thay đổi dữ liệu ứng dụng.

Migration chạy qua [workflow staging](ci-cd.md) trước các lệnh deploy. Nó kiểm tra schema tối thiểu và khóa giao dịch khi có nhiều lần áp dụng đồng thời. Với local và production, áp dụng cùng file qua quy trình tương ứng trong [hướng dẫn môi trường](environments.md).
`db:migrate` chỉ đối chiếu schema nền local/test và bỏ qua migration bổ sung này.

Tài khoản triển khai cần quyền tạo extension/schema/function nếu chưa có; runtime role cần
USAGE trên `public` và schema thực của extension, EXECUTE trên wrapper và
`unaccent(regdictionary,text)`, cùng SELECT các bảng theo chính sách hiện hữu.
Không giả định tên role hay tự sửa grants trên môi trường dùng chung.
Test kiểm chứng wrapper dưới role không phải superuser sau khi cấp các quyền trên.
BE kiểm tra hàm chuẩn hóa bằng role runtime trước khi lắng nghe HTTP. Nếu hàm thiếu hoặc role runtime không thực thi được, BE dừng khởi động và ghi thông báo cấu hình.

Migration DO là một statement nguyên tử. Test kiểm tra chạy lại, extension ở `extensions`/`public`,
search_path không chứa hai schema đó, đ/Đ → d, và rollback transaction khôi phục vị trí/wrapper trước đó.
Khi rollback deployment đã commit: dừng consumer search rồi review `DROP FUNCTION public.flowboard_search_normalize(text)`;
không tự DROP extension vì có thể được module khác dùng chung. Không cung cấp rollback phá hủy tự động.

Tham chiếu: [PostgreSQL unaccent](https://www.postgresql.org/docs/18/unaccent.html),
[LIKE và ESCAPE](https://www.postgresql.org/docs/18/functions-matching.html).

## Bằng chứng TDD và kiểm thử thực tế

- RED: 4 test HTTP thất bại khi endpoint trả 404/chưa gọi repository;
  13 test PostgreSQL thất bại vì endpoint thiếu, sau khi fixture/migration baseline đã chạy thành công.
- GREEN: `pnpm --filter @flowboard/api test:pbi047:local`: **16 passed, 0 failed, 0 skipped** trên PostgreSQL **18.6**.
- HTTP: **5 passed**, gồm auth/token revoked, validation không gọi repository,
  input Unicode/boundary, identity từ session và che lỗi DB.
- Regression: chạy đúng inventory/exclusions của script API `test`, bằng Vitest trong tiến trình
  chỉ kế thừa PATH/SystemRoot/WINDIR/TEMP/TMP + NODE_ENV=test: **66 suites passed, 11 skipped;
  922 tests passed, 123 skipped, 0 failed**. Lần regression thu thập search PostgreSQL ở mốc 15 test;
  test binding bổ sung đã chạy trong lần disposable cuối 16/16.
- Các skip là suite PostgreSQL/Mailpit cần launcher hoặc môi trường riêng; không coi skip là pass.
  Các suite SQL-upgrade/reconciliation/Card DB bị loại theo script test có sẵn; chưa chạy toàn bộ suite DB cũ.
- `pnpm --filter @flowboard/api typecheck`: pass.
- `pnpm --filter @flowboard/api build`: pass.
- `pnpm --filter @flowboard/api lint`: exit 0, 4 cảnh báo cũ ngoài phạm vi:
  hai unused type ở `src/labels/label.service.ts`, một unused import ở
  `tests/label.service.test.ts`, một unused parameter ở `tests/authorization/middleware.test.ts`.
- `git diff --check`: pass.

Runner tạo cluster tạm, chỉ listen loopback với port ngẫu nhiên, kiểm tra cluster/data-directory/user/port,
database UUID và marker. Không kế thừa DATABASE_URL/PG*/dotenv config; không nạp `.env`.
Sau test đã dừng cluster và xác minh xóa đúng thư mục tạm. Chạy ngoài sandbox cần quyền khởi động PostgreSQL;
lần chạy sandbox đầu dừng trước test vì pg_ctl không tạo được restricted token.

| BDD | Bằng chứng backend |
| --- | --- |
| 1 | Không dấu/hoa-thường/NFC/NFD, đ/d và title/description; Card có Board/List context |
| 2 | Hai Board được phép, Board riêng tư bị loại khỏi items/count; đối chiếu list Board |
| 3 | Discriminator và type filter; Board chỉ khớp tên; không tìm List độc lập |
| 4 | Combined pagination, page vượt cuối, tie bằng ID, boardId, migration unaccent |
| 5 | Nhiều request đồng thời độc lập; hotkey/debounce/render thuộc FE, chưa kiểm thử |
| 6 | Query thiếu/rỗng/whitespace/quá ngắn/quá dài/sai kiểu bị chặn trước repository |
| 7 | Guest/outsider/owner không membership/đã rời Board, Workspace membership thiếu, archived cả ba cấp |

Edge cases có kiểm chứng PostgreSQL thật: `%`, `_`, `\`, apostrophe, SQL-looking input,
count/page cùng quyền, một statement/binding không N+1, runtime function privilege.
Không sửa test cũ hoặc BDD để làm xanh.

## File thay đổi và bàn giao FE

- Mới: `src/search/{contracts,schema,repository,routes}.ts`, `drizzle/0015_global_search.sql`.
- Wiring: `index.ts`, `src/app.ts` (inject SearchRepository, production luôn cấu hình).
- Test/tooling: `tests/search.test.ts`, `tests/search.postgres.test.ts`,
  `tests/pbi047-disposable-guard.ts`, `scripts/test-pbi047-local.ts`, `package.json`, `tsconfig.scripts.json`.
- Handoff: tài liệu này. Các đường dẫn source ở trên tính từ `apps/api`.

FE tích hợp riêng: không gửi q trim dưới 2 ký tự; debounce khoảng 300ms; hủy/bỏ response cũ;
nhóm theo discriminator, dùng đúng pagination tổng; điều hướng bằng boardId/listId/card id;
render text an toàn, không chèn raw HTML; xóa cache khi logout/đổi user.
Hotkey Ctrl/Cmd+K, `/`, keyboard navigation, loading/rỗng/lỗi và dropdown chưa thuộc triển khai này.

## Lead review còn lại

- D1–D3 và hành vi boardId đã được người yêu cầu xác nhận; Lead cần đối chiếu sự khác biệt
  với chữ FTS/Board liên quan trong BDD và chốt phối hợp FE, không sửa BDD trong thay đổi này.
- Xác nhận lần chạy workflow staging đầu tiên đã áp `0015` và role runtime thực thi được hàm trên Supabase. Production áp dụng migration theo [hướng dẫn môi trường](environments.md).
- Substring không có index có thể scan nhiều hàng. Chưa đo k6 hoặc EXPLAIN trên dataset quy mô lớn;
  cần benchmark và quyết định index/sprint sau nếu cần. Không tuyên bố đã đạt SLA hiệu năng.
- Pagination ổn định với dataset cố định; các request trang khác nhau có thể thấy thay đổi dữ liệu đồng thời.
- Chưa kiểm chứng FE end-to-end hoặc toàn bộ regression DB cũ; phạm vi kiểm chứng thực tế ở trên.
