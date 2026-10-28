# Đối chiếu SQL bổ sung với auth repository

Review 4 SQL và hướng dẫn. Người dùng xác nhận 7/7 ca PostgreSQL local riêng cổng
55432 ngày 28/10/2026; agent không chạy lại suite SQL trong phiên không có cấu hình local.
Nguồn: apps/api/src/db/schema.ts, apps/api/src/db/repository.ts, apps/api/src/auth.ts.

| Bảng/cột | Schema repository cần | SQL sau nâng cấp |
| --- | --- | --- |
| users.id | UUID PK, NOT NULL | Giữ UUID PK/default hiện có; guard PK đúng cột id |
| users.full_name | text NOT NULL | Giữ varchar(255) NOT NULL; btrim/length và ánh xạ user name tương thích |
| users.email | text NOT NULL | Giữ varchar(255) NOT NULL; tìm bằng lower(btrim(email)) |
| users.password_hash | text nullable | Giữ varchar(255) nullable; Argon2 verify nhận string/null |
| users.email_verified_at | timestamptz nullable | Giữ nguyên; response xác định verified theo NULL |
| users.failed_login_count | integer NOT NULL DEFAULT 0 | Thêm nếu thiếu; cột có sẵn phải đúng kiểu/NOT NULL/default zero |
| users.locked_until | timestamptz nullable | Thêm nếu thiếu; sai kiểu/NOT NULL thì dừng |
| users.created_at | timestamptz NOT NULL DEFAULT now() | Giữ nguyên kiểu/NULL/default đang có; không xác nhận biểu thức chưa được cung cấp |
| users.updated_at | timestamptz NOT NULL DEFAULT now() | Giữ nguyên kiểu/NULL/default; repository luôn ghi Date khi lưu login state |
| login_attempts.identifier_hash | text PK NOT NULL | Tạo đúng; ON CONFLICT upsert/RETURNING cần PK này |
| login_attempts.failed_login_count | integer NOT NULL DEFAULT 0 | Tạo đúng; saveAttempt cập nhật |
| login_attempts.locked_until | timestamptz nullable | Tạo đúng; quyết định lock và cleanup |
| login_attempts.updated_at | timestamptz NOT NULL, không default | Tạo đúng; upsert/saveAttempt luôn truyền thời điểm |
| refresh_tokens.id | UUID PK NOT NULL | Tạo đúng; lookup/khóa token theo id |
| refresh_tokens.user_id | UUID NOT NULL FK users.id | FK public.users.id; ON DELETE CASCADE, ON UPDATE NO ACTION |
| refresh_tokens.family_id | UUID NOT NULL | Tạo đúng; revokeFamily lọc user_id/family_id |
| refresh_tokens.token_hash | text NOT NULL UNIQUE | Tạo đúng; chỉ lưu digest, không raw refresh token |
| refresh_tokens.created_at | timestamptz NOT NULL, không default | Tạo đúng; tokens.issue truyền Date |
| refresh_tokens.expires_at | timestamptz NOT NULL, không default | Tạo đúng; kiểm tra hết hạn |
| refresh_tokens.used_at | timestamptz nullable | Tạo đúng; refresh rotation ghi used_at |
| refresh_tokens.revoked_at | timestamptz nullable | Tạo đúng; logout/replay ghi revoked_at |

| PK/FK/CHECK/index | Đối chiếu |
| --- | --- |
| users_pkey | Giữ PK id, không thay/xóa |
| users_email_unique | Giữ unique email cũ; không thay thế uniqueness chuẩn hóa |
| users_normalized_email_unique | Phase 02 tạo UNIQUE btree lower(btrim(email)), cùng biểu thức truy vấn findUser |
| users_name_not_empty | CHECK length(btrim(full_name)) > 0, phase 02 NOT VALID → phase 03 VALIDATE |
| users_email_not_empty | CHECK length(btrim(email)) > 0, cùng hai phase |
| users_failed_count_positive | CHECK failed_login_count >= 0, cùng hai phase |
| login_attempts_pkey | PK identifier_hash, phục vụ conflict target/serialize login |
| attempts_failed_count_positive | CHECK failed_login_count >= 0, validate khi tạo bảng rỗng |
| login_attempts_cleanup_idx | btree (updated_at,identifier_hash), đúng ORDER BY của cleanup |
| refresh_tokens_pkey | PK id |
| refresh_tokens_token_hash_unique | UNIQUE token_hash |
| refresh_expiry_after_creation | CHECK expires_at > created_at |
| refresh_tokens_user_id_users_id_fk | FK UUID tới public.users.id, cascade delete/no action update |
| refresh_user_family_idx | btree (user_id,family_id), hỗ trợ revokeFamily |
| refresh_expiry_idx | btree (expires_at), đúng schema Drizzle |

Tất cả target DDL là public. RLS chỉ bật trên hai bảng mới, không thay quyền/policy
users và không chạm auth.*. RLS có thể chặn role không owner dù SQL grants đủ;
hướng dẫn yêu cầu kiểm tra riêng role triển khai/backend.

## Findings và điều chỉnh trước kiểm chứng local

- SQL 01 trước review bỏ qua default counter nếu cột có sẵn: đã thêm STOP khi khác
  zero/không default, không sửa biểu thức. Không áp dụng quy tắc này cho default id
  hoặc timestamps đã có vì chưa có bằng chứng chúng gây lỗi nghiệp vụ.
- SQL 03 trước review chỉ validate theo tên CHECK: đã kiểm tra biểu thức CHECK và
  unique index chuẩn hóa, khóa chống DDL đồng thời. Tương đương về nghiệp vụ nhưng
  khác dạng biểu thức vẫn có thể bị từ chối; DBA review riêng, không tự thay constraint.
- SQL 00 có READ ONLY/statement timeout; bổ sung lock timeout 5s như các phase còn lại.
- 00 chỉ báo cáo aggregate, không tự STOP vì count > 0. 02 kiểm tra lại và STOP trước
  DDL trong cùng transaction/khóa; không dùng báo cáo cũ làm điều kiện duy nhất.
- 01/02 không idempotent theo nghĩa chạy lại thành công: chủ ý STOP. 03 có thể lặp lại
  nếu guard khớp. Lỗi SQL cần ROLLBACK transaction trên cùng connection trước lệnh khác.
- 01/02 commit riêng: lỗi 02 không hoàn tác 01. Không rollback bằng cách xóa users,
  account/token hoặc cột đã bắt đầu được ứng dụng sử dụng.

Bộ test local riêng dùng HTTP thật/Argon2/JWT/PostgreSQL thật: người dùng xác nhận
7/7 pass sau sửa helper chỉ gửi JSON header/body khi body !== undefined, giữ nguyên
assertion HTTP. API/unit 77/77 và lint/typecheck/build API pass. Kết quả local không
chứng minh login 503 trên Supabase đã được sửa; chưa kết nối/thay đổi Supabase.
