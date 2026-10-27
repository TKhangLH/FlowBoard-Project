# PBI-006 — Thiết kế database tài khoản và xác thực

Người phụ trách: Bùi Hữu Tâm · Ngày: 27/10/2026 · Trạng thái: Đề xuất chờ review.

Bản thiết kế nền cho PBI-006, đã đối chiếu AGENTS.md và mã repo. Triển khai dùng PostgreSQL + Drizzle; migration nằm trong `apps/api/drizzle`. Kết quả kiểm thử và cách chạy xem `docs/auth-development.md`. Chưa áp dụng migration lên database dùng chung hoặc production.

Liên quan: Issue #44. Tài liệu chỉ thuộc phần tài khoản/xác thực; Workspace được tách sang `database-design-workspace.md`.

## Phạm vi

Nguồn: `dang_nhap.feature`, gồm 16 scenario. Phạm vi triển khai hiện được duyệt: login, refresh, logout, middleware xác thực và công cụ tạo tài khoản local/test băm Argon2id. Chưa triển khai đăng ký công khai, Google, xác minh email hay quên/đặt lại mật khẩu; thiết kế tương lai được giữ bên dưới.

## Bảng `users`

| Cột | Kiểu đề xuất | Ràng buộc / ý nghĩa |
| --- | --- | --- |
| `id` | UUID | PRIMARY KEY; sinh phía ứng dụng hoặc DB theo quy ước nhóm |
| `full_name` | TEXT | NOT NULL; CHECK tên sau trim không rỗng |
| `email` | TEXT | NOT NULL; CHECK không rỗng; giá trị chuẩn hóa theo chính sách bên dưới |
| `password_hash` | TEXT | Cho phép NULL nếu hỗ trợ tài khoản chỉ dùng Google; nếu chỉ email/mật khẩu thì chốt NOT NULL trước migration |
| `email_verified_at` | TIMESTAMPTZ | NULL khi chưa xác minh; chưa xác minh không tự động đồng nghĩa bị chặn nếu chức năng xác minh đang tắt |
| `failed_login_count` | INTEGER | NOT NULL DEFAULT 0; CHECK >= 0; số lần sai liên tiếp |
| `locked_until` | TIMESTAMPTZ | NULL nếu không bị chặn; thời điểm hết chặn tạm |
| `created_at` | TIMESTAMPTZ | NOT NULL, mặc định thời điểm tạo |
| `updated_at` | TIMESTAMPTZ | NOT NULL; cập nhật khi ghi thay đổi |

Đề xuất email: trim và chuyển chữ thường trước lưu/tìm; thêm UNIQUE index trên `lower(btrim(email))` để ngăn đường ghi khác tạo trùng. Việc coi email không phân biệt hoa thường cần nhóm xác nhận. Kiểm tra trước khi insert chỉ hỗ trợ thông báo; DB vẫn phải ngăn hai yêu cầu đồng thời tạo email trùng.

Không lưu mật khẩu gốc hoặc xác nhận mật khẩu. Theo tiêu chí nghiệm thu Issue #44, bắt buộc băm bằng Argon2id trước khi lưu database. Tâm cấu hình tham số băm theo môi trường; giá trị khởi đầu memoryCost=19456 KiB, timeCost=2, parallelism=1 chờ lead review và đo chi phí thực tế. Chuỗi hash chứa dữ liệu cần thiết để kiểm tra mật khẩu; không thêm cột mật khẩu thô.

Nếu `password_hash` là NULL, đăng nhập bằng mật khẩu phải thất bại an toàn. Khi hỗ trợ nhiều phương thức đăng nhập, service phải bảo đảm tài khoản có phương thức xác thực hợp lệ; không tạo tài khoản không có mật khẩu lẫn liên kết Google.

Độ mạnh mật khẩu kiểm tra tại tầng ứng dụng theo scenario: ít nhất 8 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt. Không thể kiểm tra chính sách này bằng CHECK trên hash. Giới hạn tối đa độ dài họ tên/email cần PO/nhóm thống nhất.


## Phần xác thực mở rộng cần chốt phạm vi

Các yêu cầu sau có trong file nên không được tự loại bỏ. Chỉ triển khai sau khi xác nhận phạm vi Sprint và cách quản lý xác thực của dự án; nếu dùng dịch vụ auth bên ngoài, tránh tự xây thêm kho mật khẩu/token trùng chức năng.

### Google

Nếu nhóm tự quản lý liên kết: đề xuất bảng `user_identities` gồm `id UUID PK`, `user_id UUID NOT NULL FK users`, `provider TEXT NOT NULL`, `provider_subject TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`. UNIQUE (`provider`, `provider_subject`); index `user_id`. Với Google, provider_subject là định danh ổn định từ bên cung cấp đã được backend xác thực. Đề xuất ON DELETE CASCADE từ user sang identity sau khi quy trình xóa tài khoản được chốt.

Không tự liên kết tài khoản chỉ vì email giống nhau. Cần chốt quy trình liên kết được xác thực và cách xử lý đăng ký Google trùng email. Scenario đăng nhập bằng Google chưa liên kết hiện yêu cầu báo lỗi, nên luồng đăng nhập đó không được tự tạo tài khoản; luồng đăng ký Google là luồng riêng.

### Xác minh email và đặt lại mật khẩu

Nếu tự triển khai: đề xuất bảng `user_action_tokens` gồm `id UUID PK`, `user_id UUID NOT NULL FK users ON DELETE CASCADE`, `purpose TEXT NOT NULL` (CHECK `verify_email` hoặc `reset_password`), `token_hash TEXT NOT NULL UNIQUE`, `expires_at TIMESTAMPTZ NOT NULL`, `used_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`. Index (`user_id`, `purpose`); CHECK `expires_at > created_at`.

Chỉ lưu hash token, gửi token gốc qua liên kết cho người dùng. Khi dùng, kiểm tra đúng mục đích, chưa dùng, chưa hết hạn và tiêu thụ token trong transaction cùng thao tác cập nhật tài khoản; ngăn hai yêu cầu dùng đồng thời thành công. Chốt thời hạn, quy tắc gửi lại và vô hiệu hóa token cũ với Tâm/PO. Đổi mật khẩu thành công cần quyết định cách vô hiệu hóa các token đặt lại còn lại và phiên đăng nhập cũ.

Scenario quên mật khẩu yêu cầu cùng thông báo cho email tồn tại/không tồn tại. Xác minh email được mô tả tùy chọn: cần cấu hình rõ trạng thái bật/tắt và hành vi đăng nhập sau đăng ký. Không gán mặc định “đã xác minh” cho tất cả tài khoản để né yêu cầu.

## JWT và dữ liệu Refresh Token — bắt buộc theo #44

Đăng nhập thành công phát JWT Access Token và JWT Refresh Token, phân biệt `token_use=access` và `token_use=refresh`. Refresh Token chỉ truyền bằng HttpOnly Cookie `refresh_token`; Access Token trả JSON, API nghiệp vụ nhận `Authorization: Bearer`. Tâm giữ hợp đồng API; Thuật dùng middleware `app.authenticate` và `request.userId` từ `sub` cho PBI-007.

Đề xuất bảng `refresh_tokens`:

| Cột | Kiểu đề xuất | Ràng buộc / ý nghĩa |
| --- | --- | --- |
| `id` | UUID | PRIMARY KEY; dùng làm claim jti của Refresh Token |
| `user_id` | UUID | NOT NULL; FK users.id ON DELETE CASCADE |
| `family_id` | UUID | NOT NULL; nhóm token thuộc cùng phiên/chuỗi luân chuyển |
| `token_hash` | TEXT | NOT NULL UNIQUE; SHA-256 của toàn bộ JWT refresh có độ ngẫu nhiên phù hợp; không lưu token gốc |
| `created_at` | TIMESTAMPTZ | NOT NULL |
| `expires_at` | TIMESTAMPTZ | NOT NULL; CHECK > created_at; khớp exp trong JWT |
| `used_at` | TIMESTAMPTZ | NULL; có giá trị khi token đã được đổi |
| `revoked_at` | TIMESTAMPTZ | NULL; có giá trị khi bị thu hồi |

Index (`user_id`, `family_id`) phục vụ thu hồi phiên; index `expires_at` phục vụ dọn dữ liệu. UNIQUE token_hash đã hỗ trợ tra token, không tạo thêm index trùng.

Access Token đề xuất thời hạn 15 phút, Refresh Token 7 ngày; đây là giá trị đề xuất chờ nhóm duyệt, không phải con số trong Issue. JWT cần kiểm tra chữ ký với thuật toán được cấu hình cố định, issuer, audience, exp, sub và token_use. Không đưa mật khẩu, hash hoặc bí mật vào payload. Access Token không cần lưu bản thô trong DB. Tài khoản trong sub phải tồn tại và hợp lệ.

Đăng nhập: sau khi xác thực thành công, tạo token cùng bản ghi refresh trong DB; chỉ trả thành công sau khi lưu được bản ghi. Access Token trả theo hợp đồng API, đề xuất giữ trong bộ nhớ phía FE; Refresh Token chỉ gửi bằng Set-Cookie, không đưa vào JSON hoặc localStorage. Không ghi log token, Cookie, Authorization, mật khẩu hoặc hash.

Refresh: kiểm tra JWT và hash trong DB, chưa hết hạn/thu hồi/đã dùng; đổi token trong transaction có khóa hàng hoặc điều kiện cập nhật nguyên tử. Đánh dấu token cũ đã dùng và tạo bản ghi/token mới cùng family_id. Chỉ một yêu cầu đổi token cũ được thành công. Tái sử dụng token đã dùng: từ chối và thu hồi cả family; FE cần tránh gọi refresh đồng thời và nhóm chốt cách xử lý retry để tránh thu hồi nhầm phiên. Giữ lịch sử token đã dùng trong thời hạn phát hiện replay; không xóa ngay khi đổi.

Đăng xuất: thu hồi family hiện tại và xóa cookie với cùng Path/Domain như khi đặt. Refresh Token bị thu hồi không được cấp token mới. Access Token đã phát vẫn có thể hợp lệ đến exp; nếu cần đăng xuất/vô hiệu hóa tức thời phải bổ sung cơ chế kiểm tra trạng thái phiên/denylist, chưa tự coi đã có. Sau đổi mật khẩu, đề xuất thu hồi toàn bộ refresh family của user; nhóm chốt chính sách Access Token cũ.

### HttpOnly Cookie

Bắt buộc HttpOnly theo Issue. Đề xuất thêm Secure trên môi trường HTTPS và SameSite=Lax nếu triển khai cùng site. Path phải bao phủ các endpoint refresh/logout cần cookie; xóa cookie dùng đúng cùng phạm vi. Nếu FE/API cross-site phải đánh giá lại SameSite=None cùng Secure, credentials và CORS chỉ cho origin được phép; không bật tùy tiện wildcard. HttpOnly không thay thế bảo vệ CSRF: các endpoint dùng cookie cần kiểm tra Origin và cơ chế CSRF phù hợp topology thực tế. Cấu hình localhost được tách riêng, không làm yếu cấu hình production.

## Chặn đăng nhập sai liên tiếp — bắt buộc theo #44

Thông số tạm được phép triển khai, **chờ lead review, chưa được coi là PO phê duyệt**: khóa sau lần sai thứ 6, khóa 15 phút; Access Token 15 phút, Refresh Token 7 ngày. Tất cả cấu hình được qua biến môi trường. Lần sai thứ 6 và yêu cầu trong thời gian khóa trả 429, `Retry-After` (giây), cùng message lỗi đăng nhập chung.

Dùng failed_login_count và locked_until trên users làm trạng thái dùng chung cho các instance backend. Mỗi lần sai cập nhật bộ đếm nguyên tử, tránh yêu cầu đồng thời làm mất lượt. Khi locked_until còn hiệu lực, từ chối đăng nhập kể cả mật khẩu đúng và không phát token; không kéo dài thời hạn chặn chỉ vì bị gọi tiếp. Hết hạn thì reset trạng thái trước khi xử lý lượt mới; đăng nhập thành công khi không bị chặn cũng reset bộ đếm. Serialize/khóa hàng quá trình quyết định cập nhật trạng thái và cấp phiên để đăng nhập đồng thời không bỏ qua chặn; tránh giữ transaction qua các tác vụ mạng.

Để không phân biệt email tồn tại qua biên 401/429, bổ sung bảng `login_attempts`: `identifier_hash TEXT PK` (SHA-256 của email chuẩn hóa), `failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK >= 0`, `locked_until TIMESTAMPTZ NULL`, `updated_at TIMESTAMPTZ NOT NULL`. Không lưu email gốc trong bảng này, không tạo user giả. Đây là hash định danh để tra cứu, không được coi là mã hóa email chống dò từ điển.

Mỗi lần login upsert attempt và nhận hàng đang khóa trong một câu lệnh, cập nhật `updated_at` theo lần gọi gần nhất, sau đó khóa user nếu có. Kiểm tra khóa đang hiệu lực trước Argon2id; khi bị khóa không verify kể cả dummy hash, không tăng bộ đếm hoặc kéo dài `locked_until`. Khi không khóa, verify thật/dummy rồi tăng/reset trạng thái trong cùng transaction, đồng bộ lên `users`. Refresh và logout khóa user trước token để serialize cả family. Lỗi xác thực trả về khỏi callback transaction rồi mới chuyển thành HTTP error để commit bộ đếm/thu hồi replay; lỗi ghi DB rollback, không cấp phiên thành công.

Cleanup tạm, **chờ lead review**: hàng `login_attempts` không hoạt động hơn 7 ngày và không còn khóa hiệu lực được xóa theo lô 500 hàng mỗi 10 phút; TTL/lô/chu kỳ cấu hình được. Index (`updated_at`, `identifier_hash`) phục vụ chọn hàng cũ. Một câu lệnh CTE chọn `FOR UPDATE SKIP LOCKED` rồi DELETE, bỏ qua hàng login/cleanup khác đang giữ khóa. Login dùng upsert-returning để không mất hàng giữa insert và select khi cleanup chạy đồng thời. Chưa kiểm chứng cơ chế này trên PostgreSQL thật.

Cleanup không sửa `users`: bộ đếm sai liên tiếp của user thật được khôi phục từ `users` khi tạo lại attempt. Email không tồn tại không có trạng thái user, nên lịch sử đếm bắt đầu lại sau khi hàng hết retention bị dọn; đây là chính sách lưu trữ hữu hạn cần lead review. Hàng ở đúng biên TTL, còn mới hoặc đang khóa không bị dọn. Không xóa refresh trong job này, giữ lịch sử replay đến hết hạn phát hiện.

Scheduler chạy sau khi server listen, mỗi tick một lô, không chồng lấn trong cùng process; đóng app dừng timer và chờ lô đang chạy trước khi đóng Pool. Log chỉ tổng số hàng/lỗi chung. TTL không phải giới hạn cứng số hàng: traffic định danh mới cao có thể vượt tốc độ dọn; chưa có limiter IP, cần lead chốt ngưỡng và theo dõi backlog/dung lượng.

## Đối chiếu tiêu chí nghiệm thu #44

| Tiêu chí đã xác định | Phần thiết kế đáp ứng |
| --- | --- |
| Băm Argon2id trước khi lưu DB | users.password_hash; bắt buộc Argon2id |
| Phát Access Token và Refresh Token khi đăng nhập thành công | JWT, bảng refresh_tokens và luồng cấp token |
| Refresh Token trong HttpOnly Cookie | Set-Cookie, không trả refresh trong JSON |
| Chặn tạm khi sai quá 5 lần liên tiếp | failed_login_count, locked_until, cập nhật nguyên tử; ranh giới cần xác nhận |

## Các điểm cần chốt

- Đã chọn tự quản lý trên Fastify/PostgreSQL/Drizzle; phạm vi hiện tại không có các luồng mở rộng.
- Lead review các thông số tạm nêu trên, Argon2id, giới hạn tên/email/mật khẩu, topology cookie/CORS và chính sách thu hồi Access Token tức thời nếu cần.
- Khi xác minh email bật, chốt hành vi tự đăng nhập sau đăng ký để thống nhất các scenario.

## Kiểm tra sau triển khai

- Email trùng và hai yêu cầu tạo đồng thời chỉ sinh một tài khoản.
- Không lưu mật khẩu gốc hoặc token gốc vào DB; không trả hash. Access Token trả đúng hợp đồng, Refresh Token chỉ qua HttpOnly Cookie; không log bí mật.
- Email không tồn tại và mật khẩu sai trả cùng thông báo.
- Tài khoản Google chưa liên kết không tự được tạo trong luồng đăng nhập.
- JWT bắt buộc: kiểm tra chữ ký sai, hết hạn, sai token_use/issuer/audience; Refresh Token không dùng được như Access Token.
- Refresh Token: hết hạn/thu hồi/dùng lại bị từ chối; đổi đồng thời chỉ một yêu cầu thành công; lỗi ghi DB không phát phiên thành công.
- Cookie có HttpOnly và cấu hình Secure/SameSite theo deployment; kiểm tra xóa cookie và CSRF.
- Đăng nhập sai: kiểm tra các mốc lần 5/6 theo quyết định PO, trong thời gian chặn, hết hạn chặn, reset sau thành công và nhiều yêu cầu đồng thời.

## Bàn giao

File nguồn hiện có nhiều Feature trong một file và dấu hai chấm sau Given/When/Then/And. Cần chuẩn hóa trước khi chạy parser Gherkin; lần này chưa sửa file nguồn.

Tài liệu Workspace tham chiếu `users.id` tại đây; phần tài khoản không tạo bảng Workspace. Auth do Tâm phụ trách, Workspace PBI-007 do Thuật phụ trách. Migration SQL dùng FK `REFERENCES "users"` theo search_path để cùng migration chạy được trong schema PostgreSQL test riêng; snapshot Drizzle vẫn mô tả schema mặc định. Khi mở PR sau review dùng `Updates #44`; không coi bộ test giả là bằng chứng PostgreSQL thật.

## Nguồn tham khảo kỹ thuật

Các đề xuất về cookie, throttling và rotation được đối chiếu với OWASP; ngưỡng và TTL của dự án vẫn do nhóm chốt:

- https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html
