# Bổ sung auth trên Supabase có sẵn public.users

Trạng thái: SQL để lead/DBA review; người dùng xác nhận 7/7 ca trên PostgreSQL local
riêng cổng 55432 ngày 28/10/2026. Chưa áp dụng hoặc kiểm chứng trên Supabase.
Không phải bản sửa đã kiểm chứng của toàn bộ sự cố login 503.

## Bằng chứng đã nhận

Metadata db:check do người dùng cung cấp: role/database `postgres`; schema hữu hiệu
`pg_catalog, public, extensions`; `users` được phân giải tới `public.users`, OID
17610 (OID chỉ là dấu nhận biết trong báo cáo, không hardcode vào SQL).

- `public.users.id`: UUID NOT NULL, có default, PK `users_pkey` trên id.
- `full_name`, `email`: varchar(255) NOT NULL; `password_hash`: varchar(255) nullable.
- `email_verified_at`: timestamptz nullable; created_at/updated_at: timestamptz
  NOT NULL, có default.
- Thiếu failed_login_count/locked_until. Chỉ có PK và unique `users_email_unique`
  trên email; chưa có unique email chuẩn hóa hoặc ba CHECK của schema auth.
- Không có candidate public.login_attempts/public.refresh_tokens. auth.users và
  auth.refresh_tokens tồn tại nhưng không visible theo search_path này.
- public.users có RLS=false; script không thay đổi trạng thái này hoặc policies của users.

Báo cáo được gửi chưa có history/problems hoàn chỉnh và không có giá trị default,
định nghĩa constraint/index hoặc kiểm tra dữ liệu. Vì vậy không suy ra lịch sử migration
đã áp dụng hoặc khẳng định dữ liệu đủ điều kiện thêm constraint.

Thiếu login_attempts làm bước upsert đầu tiên của login không thể thực thi trên cấu
trúc được báo cáo; thiếu các cột users và refresh_tokens cũng là các điểm cản riêng.
Đây là bằng chứng schema chưa đáp ứng repository. Chưa có log step/code cùng request
để kết luận đây là nguyên nhân duy nhất của 503; sau triển khai vẫn phải kiểm tra lại.

## Review cảnh báo trước khi quyết định DDL

| Metadata hiện có | Quyết định trong bản SQL |
| --- | --- |
| varchar(255) khác text | Giữ nguyên cả ba cột; phù hợp các thao tác auth hiện có. Cần review độ dài nếu đổi thuật toán hash sau này |
| id có default, schema Drizzle không khai báo | Giữ nguyên; repository không cần xóa default để login hoạt động |
| created_at/updated_at có default | Giữ nguyên biểu thức thực tế; metadata chỉ xác nhận có default |
| users_email_unique trên email | Giữ nguyên; không bảo đảm duy nhất sau lower/btrim, cần kiểm tra nhóm trùng chuẩn hóa |
| Thiếu CHECK/unique chuẩn hóa | Chuẩn bị bước riêng, chỉ thêm khi dữ liệu đủ điều kiện; không coi cảnh báo tên là lý do DROP constraint |
| RLS/quyền | Không đổi users hoặc auth.*; bật RLS trên hai bảng public mới, không thêm policy hoặc grant rộng |

Các cảnh báo varchar/default của db:check có thể còn xuất hiện sau migration; đó
không phải lý do đổi kiểu, xóa default hoặc tự coi auth vẫn hỏng. Exit code của
db:check cần được đọc cùng từng mục problems và quyết định tương thích của lead.

## Các artifact và thứ tự duyệt

1. `apps/api/sql/supabase-auth/00_preflight.sql`: transaction READ ONLY, kiểm tra
   metadata và chỉ trả aggregate: số email/name NULL/rỗng, số nhóm email trùng sau
   lower/btrim, số counter NULL/âm nếu cột đã có. Không trả email, tên, hash, token,
   identifier hoặc ID. DBA chạy bằng role có thể thấy toàn bộ users; kết quả từ role
   bị RLS lọc không đủ để kết luận dữ liệu sạch.
2. `01_add_auth_tables.sql`: giữ table users, PK, unique cũ, kiểu/default và dữ liệu
   cũ; chỉ bổ sung integer NOT NULL DEFAULT 0 và nullable timestamptz. Hàng users
   cũ có counter 0/lock NULL theo default, không có UPDATE/backfill tùy ý.
   Tạo hai bảng public với PK, token_hash unique, CHECK, FK user_id → public.users.id
   ON DELETE CASCADE và ba index đúng schema repo, gồm index cleanup của migration 0001.
3. `02_add_users_constraints.sql`: review/phê duyệt riêng sau preflight; kiểm tra lại
   dữ liệu trong cùng transaction và khóa users trước khi thêm CHECK NOT VALID và
   unique index chuẩn hóa. Không có điều chỉnh hoặc xóa account. Nếu target name đã
   tồn tại, script dừng; DBA đối chiếu định nghĩa và chuẩn bị bản chỉ thêm mục còn thiếu.
4. `03_validate_users_constraints.sql`: sau khi xác nhận định nghĩa CHECK, kiểm tra
   biểu thức CHECK/index (chuẩn hóa khoảng trắng/ngoặc/cast text), kiểm tra lại vi phạm
   rồi VALIDATE ba CHECK. Khác biểu thức hoặc thiếu unique chuẩn hóa thì STOP.
   NOT VALID ở bước 02 vẫn chặn các ghi mới vi phạm;
   chưa VALIDATE nghĩa là công việc constraint vẫn chưa hoàn tất.

Tất cả DDL đích đều ghi rõ public; không sửa bất kỳ object nào trong schema auth.
Không DROP/TRUNCATE/DELETE/UPDATE, đổi kiểu/default cũ, seed, grant hoặc tắt RLS.
SQL 01 bật RLS chỉ trên hai bảng vừa tạo để không vô tình công khai bảng auth ứng
dụng qua Data API do default privileges của Supabase. Không FORCE RLS. Role owner
thường dùng bởi kết nối backend trong báo cáo phải được xác nhận khi triển khai;
role không phải owner/BYPASSRLS sẽ cần policy/quyền tối thiểu được review riêng.
Không cấp BYPASSRLS hoặc quyền rộng để né vấn đề. Chưa có bằng chứng owner/quyền của
các bảng mới vì chúng chưa được tạo.

Phase 01/02 là one-shot, không tự chạy lại khi phase trước đã thành công. Phase 00
có thể chạy lại để đọc; phase 03 có thể validate lại nếu các guard vẫn thỏa mãn.
Guard SQL 01 kiểm tra kiểu/nullability và PK users trước thay đổi; chấp nhận
text/varchar, giữ default id/timestamps và yêu cầu default counter có sẵn là zero.
Default counter khác/thiếu thì STOP để review, không tự thay default.
Nếu hai bảng public đã xuất hiện sau báo cáo,
script dừng thay vì che drift bằng CREATE TABLE IF NOT EXISTS.

## Triển khai và phục hồi

- DBA xác nhận đúng project/database, đọc preflight cùng metadata mới, review backup
  và thời gian bảo trì. Nếu số vi phạm > 0: dừng bước constraint, xin quyết định xử lý
  dữ liệu riêng; không tự sửa/xóa. Có thể duyệt phase 01 độc lập với phase constraint,
  nhưng unique chuẩn hóa còn thiếu là rủi ro account mơ hồ cần được chốt trước release.
- Các script dùng transaction, lock_timeout 5s và statement_timeout 60s. Chạy cả file,
  không tách statement bằng tay; với psql dùng ON_ERROR_STOP. Chúng không nạp .env.
  Đây không phải hướng dẫn tự chạy từ agent; lead chọn kênh triển khai hiện có.
- Phase 01/02 cần ACCESS EXCLUSIVE trên users; có thể chặn request. Timeout hoặc lỗi
  trước COMMIT phải rollback cả phase, không tiếp tục COMMIT phần còn lại. Hai phase
  đã COMMIT là hai thay đổi độc lập; lỗi phase sau không hoàn tác phase trước.
- Với bảng users lớn, review thời gian quét và kế hoạch CREATE UNIQUE INDEX CONCURRENTLY
  riêng thay cho phase 02 hiện tại. Không chỉ chèn CONCURRENTLY vào trong transaction;
  cần xử lý riêng index invalid/failed, dữ liệu trùng và lịch sử phase.
- Không rollback bằng DROP users/bảng mới hoặc xóa hai cột khi đã có traffic. Nếu cần
  dừng triển khai, dừng traffic/job thích hợp, rollback app theo quy trình và chuẩn bị
  phương án forward-fix được duyệt. Không xóa dữ liệu mới để giả lập DB cũ.
- Sau deploy, DBA kiểm tra metadata/FK/RLS/quyền và chạy lại db:check bằng kết nối
  backend. Kiểm tra HTTP login/refresh/logout và cleanup trên môi trường được phép;
  event step/code xác định vấn đề còn lại, không chỉ dùng /health.

## Lịch sử migration khi users đã tồn tại

Không thêm các file này vào journal Drizzle 0000/0001 và không sửa hai SQL/snapshot
cũ. `scripts/migrate.ts` hiện vẫn dành riêng local/test với lịch sử Drizzle cũ;
không chạy `db:migrate` vào Supabase để áp dụng bản bổ sung. Nếu journal DB thiếu,
runner có thể thử CREATE TABLE users của 0000 rồi thất bại hoặc triển khai sai phạm vi.

Lead phải chọn một nguồn lịch sử cho shared DB trước khi apply:

- Nếu shared DB đang dùng Supabase migrations: đưa từng phase đã duyệt vào version
  mới của luồng Supabase hiện có; triển khai bằng quy trình đó để nó ghi lịch sử.
  Không chạy 0000 và không tự ghi version/statement giả vào bảng hệ thống.
- Nếu DBA chạy SQL trực tiếp: ghi version/phase, SHA-256 chính xác của artifact đã
  duyệt, thời điểm, người thực hiện và kết quả vào deployment ledger hiện có. Phải
  reconcile lịch sử bằng quy trình đã duyệt trước khi đưa cùng thay đổi vào runner.
  Không coi apply bằng SQL Editor là đã được journal Drizzle tự ghi nhận.
- Muốn chuyển shared DB sang Drizzle sau này: trước hết inventory toàn bộ metadata,
  dữ liệu và lịch sử thực; lập baseline của DB hiện có và một luồng migration tương
  thích cho shared DB. Varchar/default được chấp nhận phải ghi thành quyết định
  baseline rõ ràng. Không chèn hash/timestamp của 0000 để giả rằng 0000 đã chạy.

Hiện chưa có history đầy đủ để quyết định repair/baseline cụ thể. Bản bàn giao này
không tạo ledger/schema mới, không sửa bảng lịch sử và không tuyên bố 0000 đã applied.

## Kiểm chứng

Người dùng xác nhận ngày 28/10/2026: `test:sql-upgrade` chạy trên PostgreSQL local riêng
cổng 55432, **7/7 pass** sau sửa helper post(): chỉ gửi Content-Type application/json
và JSON.stringify(body) khi body !== undefined. Giữ nguyên assertion login/refresh 200,
logout 204 và refresh sau logout 401. Đây là kết quả người dùng cung cấp từ terminal
riêng, agent không chạy lại suite SQL vì phiên agent không có cấu hình local.

API/unit **77/77 pass**; lint/typecheck/build API pass trong phiên agent trước bàn giao,
đồng thời được người dùng xác nhận. Không kết nối Supabase và không khẳng định login
503 trên Supabase đã hết. Local test không kiểm chứng role/policy/pooler hoặc dữ liệu
thực tế trên Supabase, cũng không thay thế quyết định triển khai/lịch sử của lead/DBA.

Khi có DB local disposable riêng, lead nên thử: users varchar(255) với UUID default,
dữ liệu tổng hợp đã có; apply 01/02/03 và kiểm tra dữ liệu/default/unique cũ còn nguyên;
email khác hoa/thường hoặc khoảng trắng phải chặn phase 02; name rỗng/counter âm phải
chặn; cấu trúc sai hoặc bảng đã có phải STOP mà không thay đổi một phần. Kiểm tra
rollback khi FK/index lỗi và chạy lại đúng phase đã thất bại sau khi review, không
chạy lại toàn bộ các phase đã COMMIT. Không dùng dữ liệu user/token thật cho test.

Đối chiếu hành vi PostgreSQL: [RLS và owner/default deny](https://www.postgresql.org/docs/current/ddl-rowsecurity.html),
[NOT VALID/VALIDATE và khóa ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html),
[unique index và CONCURRENTLY](https://www.postgresql.org/docs/current/sql-createindex.html).

## Bộ kiểm chứng local đã chuẩn bị

Lệnh riêng `pnpm.cmd --filter @flowboard/api test:sql-upgrade` chạy
`tests/sql-upgrade.test.ts`. Không thuộc lệnh unit test mặc định vì nó chủ động tạo/xóa
fixture trong public. Không gọi Drizzle migrate/seed và không nạp `.env`.

DBA tạo **một database local mới, rỗng, chỉ dành cho suite này**, tên ví dụ
`flowboard_test_auth_upgrade`, bằng công cụ PostgreSQL local đang dùng. Role chạy cần
CONNECT và CREATE trong schema public, là owner các bảng do suite tạo; không cần
superuser/BYPASSRLS, không cần quyền tạo role. Không dùng DB local đang có dữ liệu.

Ví dụ DBA chạy bằng PostgreSQL client local (thay hai tên role bằng role local đã
được tạo; không dùng role/endpoint Supabase):

```powershell
createdb -h 127.0.0.1 -U LOCAL_ADMIN -O LOCAL_TEST_ROLE flowboard_test_auth_upgrade
```

LOCAL_ADMIN cần quyền tạo database; LOCAL_TEST_ROLE là owner DB mới và là role suite
sử dụng. Nếu chưa cài createdb/PostgreSQL local, DBA có thể tạo cùng DB bằng pgAdmin.
Role không cần được cấp superuser/BYPASSRLS để chạy suite. Không tạo extension hoặc
bảng ứng dụng khác trong DB này trước lần chạy; harness cố ý từ chối DB không rỗng.

1. Cấp `AUTH_TEST_DATABASE_URL` qua môi trường process bằng cơ chế secret của máy local.
   Chỉ postgres/postgresql, host localhost/127.0.0.1/::1, tên DB `flowboard_test...`,
   không query/fragment. Có thể dùng role local không password nếu DBA đã cấu hình
   xác thực local phù hợp; không dán mật khẩu hoặc URL Supabase vào terminal/chat.
2. Chạy trong PowerShell từ repo:

```powershell
$env:AUTH_ALLOW_LOCAL_DATABASE = 'true'
$env:AUTH_SQL_UPGRADE_ALLOW_PUBLIC_SCHEMA = 'true'
try {
  pnpm.cmd --filter @flowboard/api test:sql-upgrade
} finally {
  Remove-Item Env:AUTH_ALLOW_LOCAL_DATABASE -ErrorAction SilentlyContinue
  Remove-Item Env:AUTH_SQL_UPGRADE_ALLOW_PUBLIC_SCHEMA -ErrorAction SilentlyContinue
  Remove-Item Env:AUTH_TEST_DATABASE_URL -ErrorAction SilentlyContinue
}
```

Vitest đặt NODE_ENV=test và envDir=false. Guard chỉ dùng AUTH_TEST_DATABASE_URL,
**không đọc hoặc fallback DATABASE_URL**. Thiếu cấu hình/opt-in thì fail trước kết nối,
không skip giả. Nếu DB có bảng/view/sequence ngoài hệ thống thì dừng trước DDL;
advisory lock tránh hai suite cùng chạy trên DB này. Không tự tạo DB bằng credential admin.

Suite gồm 7 ca PostgreSQL thật (người dùng xác nhận đã chạy 7/7 pass):

1. Dựng users cũ: UUID PK/default gen_random_uuid(), varchar(255), timestamptz,
   unique email cũ, hai account tổng hợp với Argon2 thật; chạy cả 00→01→02→03.
   Snapshot 7 cột cũ cùng kiểu/default trước/sau phải giống nhau; counter=0, lock=NULL.
   Inspect metadata mới rồi listen HTTP thật trên loopback port ngẫu nhiên,
   dùng repository PostgreSQL, login→refresh→logout→refresh bị từ chối. Không app.inject,
   không repository giả. Fixture default được chọn cho local, không khẳng định đó là
   biểu thức default thực tế chưa được cung cấp của Supabase.
2. Hai email tổng hợp khác hoa/thường/khoảng trắng: preflight báo 1 nhóm trùng,
   02 fail P0001, không để lại CHECK/index của phase 02; dữ liệu và phase 01 còn nguyên.
3. Name tổng hợp chỉ chứa khoảng trắng: 02 dừng, không chỉnh dữ liệu.
4. Chạy lại 01/02 phải dừng; 03 có thể lặp lại sau validation thành công.
5. Gây xung đột tên index cuối phase 01: lỗi phải rollback cả bảng/cột vừa thêm,
   bảo toàn users đã tồn tại.
6. Counter có sẵn với default 5: 01 dừng, không đổi default hoặc giá trị.
7. Thay CHECK bằng biểu thức khác trên fixture local: 03 dừng, không validate sai.

Sau mỗi ca, chỉ xóa ba bảng do suite tạo và object xung đột tên do chính ca đó tạo;
không DROP SCHEMA/CASCADE, không đụng auth.*. Pool đóng ở afterAll. Nếu mất kết nối
và cleanup không làm được, fixture có thể còn lại: không tự xóa bằng credential khác,
DBA kiểm tra và dùng một DB disposable mới cho lần chạy tiếp theo.

## Review RLS và giới hạn của suite

Hai bảng mới bật RLS, không có policy. Role owner (không FORCE RLS) được phép truy cập;
role thông thường dù có SQL grants vẫn bị default deny. Suite xác nhận RLS bật và
HTTP owner hoạt động; **không mô phỏng role backend khác owner, pooler, Data API hoặc
default privileges của Supabase**. Không coi thành công dưới owner là đủ cho role khác.
DBA phải kiểm tra current_user, owner, BYPASSRLS/FORCE RLS và policy dưới đúng session
backend thật. Với non-owner, chuẩn bị policy/quyền tối thiểu riêng để lead duyệt;
không tắt RLS/cấp BYPASSRLS hoặc grant rộng để làm test/login xanh.

Review tĩnh đã đối chiếu đủ các cột/PK/FK/CHECK/index với schema.ts và repository.ts;
mapping chi tiết nằm trong `docs/supabase-auth-schema-review.md`. Kết quả 7/7 SQL/HTTP
local là xác nhận từ người dùng; phiên agent không giữ cấu hình kết nối local đó.
