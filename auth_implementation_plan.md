# Kế hoạch triển khai API Xác thực (Auth Implementation Plan)

> **TÀI LIỆU CŨ — không dùng để triển khai.** Người phụ trách auth hiện tại: Bùi Hữu Tâm.
> Thiết kế nền: `docs/database-design-auth.md`; hợp đồng API: `docs/ke-hoach-api-dang-nhap.md`.
> Nội dung lịch sử bên dưới có schema/identifier/cookie/token reset không còn áp dụng.
> Phạm vi hiện tại chỉ login, refresh, logout và middleware; chưa triển khai các luồng mở rộng.

1. Thiết kế cơ sở dữ liệu (PostgreSQL + Drizzle ORM)
Bảng users cần thiết kế các trường sau:
a. id: UUID (Khóa chính).
b. account_name: Varchar (Unique, Bắt buộc - dùng làm tên tài khoản đăng nhập chính).
c. password_hash: Varchar (Bắt buộc - Băm bằng thuật toán argon2id).
d. full_name: Varchar (Bắt buộc).
e. email: Varchar (Unique, Tùy chọn - dùng để xác minh hoặc khôi phục mật khẩu).
f. phone_number: Varchar (Unique, Tùy chọn - bổ sung để xác thực nếu cần).
g. google_id: Varchar (Unique, Tùy chọn - dùng cho liên kết tài khoản Google).
h. is_verified: Boolean (Mặc định là false).
i. reset_token và reset_token_expires: Varchar và Timestamp (Dùng cho chức năng quên mật khẩu).

2. Cấu trúc API Đăng ký (POST /api/auth/register)
a. Xác thực dữ liệu đầu vào (Zod):
Bắt buộc nhận account_name, password (kiểm tra chặt chẽ ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt) và full_name.
Tùy chọn nhận email, phone_number. Nếu nhập email thì phải đúng định dạng.
b. Logic xử lý:
Kiểm tra trùng lặp account_name hoặc email trong cơ sở dữ liệu. Trả lỗi nếu đã tồn tại.
Băm password bằng argon2id và lưu vào hệ thống.
Nếu người dùng có cung cấp email và hệ thống yêu cầu xác minh, trả về thông báo yêu cầu kiểm tra email và giữ trạng thái is_verified bằng false.

3. Cấu trúc API Đăng nhập (POST /api/auth/login)
a. Xác thực dữ liệu đầu vào (Zod):
Nhận identifier (có thể là account_name hoặc email) và password.
b. Logic xử lý:
Tìm người dùng theo identifier. Nếu không tồn tại hoặc sai mật khẩu, trả về một lỗi chung để bảo mật.
Kiểm tra is_verified nếu hệ thống yêu cầu xác minh.
Tạo Access Token và Refresh Token, lưu an toàn vào cookie với cờ httpOnly, Secure, SameSite.

4. Kịch bản Đăng nhập/Đăng ký qua Google (POST /api/auth/google)
a. Logic xử lý:
Nhận Google Token từ phía Client và giải mã.
Nếu chưa có tài khoản: Tạo người dùng mới, lưu google_id, đánh dấu is_verified là true và cấp phiên đăng nhập.
Nếu tài khoản Google chưa liên kết: Yêu cầu đăng nhập bằng tài khoản truyền thống để tiến hành liên kết.

5. API Quên và Đặt lại mật khẩu
a. Quên mật khẩu (POST /api/auth/forgot-password):
Nhận email. Luôn trả về thông báo thành công chung ("Nếu email có trong hệ thống...") để tránh rò rỉ dữ liệu người dùng.
Nếu email hợp lệ, sinh reset_token, lưu thời gian hết hạn và mô phỏng gửi email.
b. Đặt lại mật khẩu (POST /api/auth/reset-password):
Nhận token, mật khẩu mới và xác nhận mật khẩu mới.
Kiểm tra token còn hạn không.
Kiểm tra độ mạnh mật khẩu mới bằng Zod và cập nhật password_hash mới.
