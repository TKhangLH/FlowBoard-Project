# Điều tra login 503 và cleanup

Login trả 503 chung khi lỗi không phải AuthError/4xx. Cleanup là job nền có catch riêng;
hai log thất bại không chứng minh cùng nguyên nhân. `/health` kiểm tra kết nối DB qua `SELECT 1` có timeout và trả 503 `DATABASE_UNAVAILABLE` nếu lỗi (không kiểm tra chi tiết từng bảng như `db:check`).

## Chẩn đoán mới

Event `request_failed` có `requestId`, `step`, `code`. Các bước login:
`login.lock_attempt`, `login.find_user`, `login.verify_password`, `login.save_attempt`,
`login.save_user`, `login.issue_tokens`, `login.insert_refresh`, `login.transaction`.
Bước transaction bao gồm lấy connection, BEGIN, COMMIT và lỗi transaction khác;
không suy ra chính xác BEGIN hay COMMIT chỉ từ bước này.
Event `login_attempts_cleanup_failed` có bước `cleanup.delete_attempts` và mã lỗi.

Mã được đối chiếu Set allowlist cố định, duyệt tối đa 8 tầng cause (bao gồm lỗi Drizzle).
Mã không nhận diện là `UNKNOWN`; không suy đoán từ message. Không log raw error,
stack, SQL, tham số, thông tin kết nối, email, mật khẩu, JWT hay cookie.
Response và kiểm tra bảo mật giữ nguyên; lỗi DB vẫn thất bại và rollback.

## Công cụ chỉ đọc

Quản trị viên cấp `DATABASE_URL` qua môi trường process/kênh bí mật hiện có.
Không dán URL vào chat, command history hoặc tài liệu. Công cụ không nạp `.env`.
Chạy từ repo, với cùng cấu hình kết nối/role/search_path của backend:

```powershell
$env:AUTH_DB_CHECK_ALLOW_CONNECT = 'true'
try {
  pnpm.cmd --filter @flowboard/api db:check
} finally {
  Remove-Item Env:AUTH_DB_CHECK_ALLOW_CONNECT -ErrorAction SilentlyContinue
}
```

Cờ trên là opt-in cho kết nối; không thay đổi DB. Thiếu URL hoặc opt-in sẽ dừng
trước khi kết nối, exit 1 và không in giá trị. Không cần JWT secret hay tài khoản login.

Công cụ dùng một connection, `BEGIN READ ONLY`, rồi `ROLLBACK`; không migrate/seed,
không đọc hàng users/login_attempts/refresh_tokens, không thử INSERT/UPDATE/DELETE.
Chỉ truy vấn catalog và metadata migration. Báo cáo gồm:

- Role/search_path thực tế, schema hữu hiệu, các bảng trùng tên và bảng được phân giải.
- Cột/kiểu/NULL/sự hiện diện default so với schema Drizzle.
- Quyền USAGE/CONNECT và quyền cấp cột mà auth repository cần; DELETE riêng cho cleanup.
- RLS có hiệu lực, metadata policy (không đọc biểu thức), constraint/index,
  cấu trúc primary key và FK refresh trỏ đúng bảng users được phân giải.
- Metadata bảng lịch sử Drizzle/Supabase nếu tồn tại; tối đa 200 hàng lịch sử
  chỉ gồm id/hash/created_at của migration hoặc version, không đọc statements.
  Thiếu quyền đọc lịch sử được báo mã an toàn và không làm mất phần kiểm tra catalog.

Listener `error` được gắn lên client ngay khi lấy từ pool, trước `BEGIN READ ONLY`.
Handler không throw, chỉ gửi step/code qua diagnostics an toàn. Event lỗi đánh dấu
client hỏng, ngắt chờ query và chặn mọi query tiếp theo, kể cả rollback trên socket hỏng.
Promise query reject muộn vẫn có handler; không tạo unhandled rejection.
Nếu chỉ query reject mà không có event, công cụ thử rollback trước khi hủy client.
Client lỗi được `release(true)` đúng một lần để loại khỏi pool; luôn gọi `pool.end()`
trong cleanup, kể cả rollback/release thất bại. Lỗi cleanup có bước `db.rollback`,
`db.release`, `db.end`, không in raw error và không xuất báo cáo thành công.
Listener an toàn được giữ qua teardown để bắt event muộn; pool chỉ dùng cho một lần chạy.
Nếu chính driver từ chối `end()`, công cụ báo thất bại; không thể khẳng định socket
đã đóng chỉ từ việc gọi API. Test lifecycle dùng client/pool giả, không kiểm chứng TCP thật.

Exit 1 khi có vấn đề catalog hoặc lỗi kết nối/truy vấn; exit 0 chỉ có nghĩa các kiểm tra
catalog đã qua, không chứng minh login thành công. Constraint/index trùng tên vẫn cần
DBA đối chiếu định nghĩa thực tế với SQL migration; công cụ không in SQL định nghĩa.
Không kiểm chứng biểu thức default/check, trigger, tác dụng policy, network từ host
khác hay quyền ghi bằng thực thi. Kiểm tra SQL Editor với role quản trị không thay
cho kiểm tra bằng role backend. Lịch sử migration không có/không đọc được không chứng
minh migration chưa chạy; luôn đối chiếu cấu trúc thật.

Journal repo có `0000_lush_nick_fury` (1793086805087) tạo bảng và
`0001_old_the_spike` (1793089913902) thêm index cleanup. Không chạy lại 0000 trên DB
đã có dữ liệu. Schema/snapshot trong repo khớp nhau; chưa có bằng chứng về schema Supabase.

## Quyết định sau khi có kết quả

| Mã/bằng chứng | Hướng điều tra |
| --- | --- |
| ENOTFOUND/EAI_AGAIN, ECONNREFUSED/ECONNRESET, TLS, lớp 08 | DNS/mạng/TLS/endpoint/pooler từ host API |
| 28P01/28000 | Xác thực role DB; quản trị viên kiểm tra qua kênh bí mật |
| 42501 | USAGE/quyền bảng/cột/RLS và bước thất bại |
| 42P01/42703 | Bảng/cột thiếu hoặc search_path trỏ sai; đối chiếu catalog |
| 235xx/42P10 | Constraint hoặc conflict target; đối chiếu cấu trúc |
| 53300/57014/40P01/40001 | Giới hạn connection, timeout, deadlock, serialization |
| UNKNOWN | Chưa đủ bằng chứng; không log message để đoán nguyên nhân |

Timeout không tự chứng minh lỗi mạng; có thể cạn pool/chờ DB. Thiếu riêng index cleanup
không chứng minh login 503. Lỗi crypto có bước riêng và thường không có mã DB.
Nguồn mã: https://www.postgresql.org/docs/current/errcodes-appendix.html

Lead/DBA cần đối chiếu event theo requestId/thời điểm và báo cáo metadata trước khi
duyệt sửa cấu hình, migration bổ sung giữ dữ liệu hoặc grant tối thiểu. Không sửa
Supabase auth.users, tắt RLS hoặc cấp quyền rộng. Repo không kèm migration phỏng đoán.

## Giới hạn kiểm chứng lần sửa này

Process không có DATABASE_URL/AUTH_TEST_DATABASE_URL hay opt-in DB local riêng.
Không kết nối Supabase và không chạy HTTP thật với PostgreSQL. Test catalog dùng
fixture metadata; test HTTP dùng Fastify inject và repository tổng hợp, chỉ xác minh
chẩn đoán/response/rollback mô phỏng. Chưa xác minh nguyên nhân gốc của sự cố thật.
