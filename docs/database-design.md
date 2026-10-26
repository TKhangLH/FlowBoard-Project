# FlowBoard — Thiết kế database tài khoản và Workspace

Người phụ trách: Bùi Hữu Tâm · Ngày: 26/10/2026 · Trạng thái: Đề xuất chờ review.

Liên quan: PBI-006 / Issue #44 (đăng nhập), PBI-007 / Issue #25 (Workspace). Đây là một phần của các PBI; hoàn thành tài liệu không đồng nghĩa hoàn thành toàn bộ PBI.

## 1. Phạm vi và căn cứ

Bản thiết kế dựa trên hai file được cung cấp: `dang_nhap.feature` và `workspace.feature`. Chưa có bản checkout repo, AGENTS.md, schema hiện hành hoặc quyết định về ORM để đối chiếu. Vị trí lưu đề xuất: `docs/database-design.md`, điều chỉnh nếu repo có quy ước khác. Không có kết nối database, migration hoặc thay đổi backend được thực hiện.

Kiểu dữ liệu dưới đây đề xuất theo PostgreSQL; cần đối chiếu stack của nhóm trước khi triển khai. Tên cột, UUID, cách chuẩn hóa email và các giới hạn kỹ thuật là đề xuất, không phải yêu cầu đã được PO duyệt.

| Nguồn scenario                        | Yêu cầu xác định                       | Ảnh hưởng dữ liệu                                  |
| ------------------------------------- | -------------------------------------- | -------------------------------------------------- |
| Đăng ký bằng Email và Mật khẩu        | Họ tên, email, mật khẩu; tạo tài khoản | `users`, lưu hash thay mật khẩu gốc                |
| Đăng ký thất bại khi Email đã tồn tại | Không tạo email trùng                  | Ràng buộc duy nhất cho email đã chuẩn hóa          |
| Đăng nhập bằng Email và Mật khẩu      | Kiểm tra tài khoản và mật khẩu         | Tra email, kiểm tra hash                           |
| Đăng ký/đăng nhập Google              | Liên kết tài khoản với Google          | Cần định danh bên cung cấp, không dựa riêng email  |
| Xác minh email tùy chọn               | Phân biệt đã/chưa xác minh             | `email_verified_at` và dữ liệu token nếu bật       |
| Quên/đặt lại mật khẩu                 | Liên kết có thời hạn, đổi mật khẩu     | Dữ liệu token đặt lại nếu thuộc phạm vi triển khai |
| Tạo Workspace và cấp Admin            | Tên, mô tả, người tạo có quyền Admin   | `workspaces` và bản ghi `workspace_members`        |
| Hiển thị danh sách Workspace          | Chỉ Workspace người dùng tham gia      | Truy vấn theo membership                           |
| Tên Workspace rỗng/ký tự đặc biệt     | Từ chối dữ liệu không hợp lệ           | Validation; bộ ký tự hợp lệ cần PO chốt            |

## 2. Quan hệ và quyết định thiết kế

Một người có thể tham gia nhiều Workspace; một Workspace có nhiều người. Dùng bảng nối `workspace_members` để lưu vai trò theo từng Workspace. Đây là đề xuất đáp ứng yêu cầu thành viên, cần review cùng kịch bản phân quyền PBI-009 chưa được cung cấp.

```mermaid
erDiagram
    users ||--o{ workspace_members : tham_gia
    workspaces ||--|{ workspace_members : co_thanh_vien
    users ||--o{ workspaces : tao
    users {
        uuid id PK
        text full_name
        text email
        text password_hash
        timestamptz email_verified_at
    }
    workspaces {
        uuid id PK
        text name
        text description
        uuid created_by FK
    }
    workspace_members {
        uuid workspace_id PK, FK
        uuid user_id PK, FK
        text role
    }
```

ERD biểu diễn quy tắc ứng dụng: Workspace được tạo kèm ít nhất một Admin. Khóa ngoại riêng lẻ không bảo đảm Workspace luôn có thành viên/Admin; thao tác tạo cần transaction và thao tác thay đổi thành viên cần kiểm tra tương ứng.

ADR đề xuất: Lưu vai trò trong `workspace_members` để cùng một người có thể là Admin ở Workspace A và Member/Observer ở Workspace B; không đặt một cột vai trò Workspace chung trong `users`.

## 3. Bảng `users`

| Cột                 | Kiểu đề xuất | Ràng buộc / ý nghĩa                                                                                          |
| ------------------- | ------------ | ------------------------------------------------------------------------------------------------------------ |
| `id`                | UUID         | PRIMARY KEY; sinh phía ứng dụng hoặc DB theo quy ước nhóm                                                    |
| `full_name`         | TEXT         | NOT NULL; CHECK tên sau trim không rỗng                                                                      |
| `email`             | TEXT         | NOT NULL; CHECK không rỗng; giá trị chuẩn hóa theo chính sách bên dưới                                       |
| `password_hash`     | TEXT         | Cho phép NULL nếu hỗ trợ tài khoản chỉ dùng Google; nếu chỉ email/mật khẩu thì chốt NOT NULL trước migration |
| `email_verified_at` | TIMESTAMPTZ  | NULL khi chưa xác minh; chưa xác minh không tự động đồng nghĩa bị chặn nếu chức năng xác minh đang tắt       |
| `created_at`        | TIMESTAMPTZ  | NOT NULL, mặc định thời điểm tạo                                                                             |
| `updated_at`        | TIMESTAMPTZ  | NOT NULL; cập nhật khi ghi thay đổi                                                                          |

Đề xuất email: trim và chuyển chữ thường trước lưu/tìm; thêm UNIQUE index trên `lower(btrim(email))` để ngăn đường ghi khác tạo trùng. Việc coi email không phân biệt hoa thường cần nhóm xác nhận. Kiểm tra trước khi insert chỉ hỗ trợ thông báo; DB vẫn phải ngăn hai yêu cầu đồng thời tạo email trùng.

Không lưu mật khẩu gốc hoặc xác nhận mật khẩu. Lựa chọn băm Argon2id theo PBI-006 cần Thuật đối chiếu cấu hình dự án khi làm API. Chuỗi hash chứa dữ liệu cần thiết để kiểm tra mật khẩu; không thêm cột mật khẩu thô.

Nếu `password_hash` là NULL, đăng nhập bằng mật khẩu phải thất bại an toàn. Khi hỗ trợ nhiều phương thức đăng nhập, service phải bảo đảm tài khoản có phương thức xác thực hợp lệ; không tạo tài khoản không có mật khẩu lẫn liên kết Google.

Độ mạnh mật khẩu kiểm tra tại tầng ứng dụng theo scenario: ít nhất 8 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt. Không thể kiểm tra chính sách này bằng CHECK trên hash. Giới hạn tối đa độ dài họ tên/email cần PO/nhóm thống nhất.

## 4. Bảng `workspaces`

| Cột           | Kiểu đề xuất | Ràng buộc / ý nghĩa                                        |
| ------------- | ------------ | ---------------------------------------------------------- |
| `id`          | UUID         | PRIMARY KEY                                                |
| `name`        | TEXT         | NOT NULL; CHECK tên sau trim không rỗng                    |
| `description` | TEXT         | NULL được phép, đề xuất vì scenario chưa xác nhận bắt buộc |
| `created_by`  | UUID         | NOT NULL; FK → `users.id`; ON DELETE RESTRICT              |
| `created_at`  | TIMESTAMPTZ  | NOT NULL, mặc định thời điểm tạo                           |
| `updated_at`  | TIMESTAMPTZ  | NOT NULL; cập nhật khi ghi thay đổi                        |

Không thêm UNIQUE cho tên Workspace khi chưa có yêu cầu tên duy nhất. `created_by` ghi nhận người tạo, không thay thế membership và không tự cấp quyền khi kiểm tra truy cập.

Đề xuất index `workspaces(created_by)` để hỗ trợ kiểm tra tham chiếu/xử lý theo người tạo. Danh sách Workspace của người dùng phải lấy qua membership.

Chưa đặt regex CHECK cho ký tự đặc biệt: cần chốt cách xử lý tiếng Việt, dấu cách, dấu gạch nối, dấu nháy, số và giới hạn độ dài. Ví dụ hợp lệ hiện có là “Dự án Agile”; không dùng quy tắc chỉ cho ASCII.

## 5. Bảng `workspace_members`

| Cột            | Kiểu đề xuất | Ràng buộc / ý nghĩa                                                                     |
| -------------- | ------------ | --------------------------------------------------------------------------------------- |
| `workspace_id` | UUID         | NOT NULL; FK → `workspaces.id`; ON DELETE CASCADE                                       |
| `user_id`      | UUID         | NOT NULL; FK → `users.id`; ON DELETE RESTRICT                                           |
| `role`         | TEXT         | NOT NULL; CHECK trong `Admin`, `Member`, `Observer` nếu PBI-009 xác nhận bộ vai trò này |
| `joined_at`    | TIMESTAMPTZ  | NOT NULL, mặc định thời điểm thêm                                                       |

PRIMARY KEY (`workspace_id`, `user_id`) ngăn thêm cùng người hai lần vào cùng Workspace. Thêm index (`user_id`, `workspace_id`) để liệt kê Workspace của một người. Không thêm UNIQUE trên riêng `user_id` hoặc `workspace_id`.

File Workspace xác nhận quyền Admin; Member/Observer lấy từ tên PBI-009 đã hiển thị trên backlog, chưa có chi tiết quyền. Ma trận quyền phải đối chiếu file phân quyền trước triển khai. Không cho client tự quyết role Admin khi tham gia Workspace.

Khi tạo Workspace: lấy user ID từ phiên đăng nhập đã xác thực; trong một transaction, insert Workspace và insert membership Admin cho người tạo; chỉ trả 201 sau commit. Nếu insert membership lỗi phải rollback Workspace.

Đề xuất chính sách xóa thận trọng: xóa Workspace sẽ xóa membership của nó; xóa user đang được tham chiếu bị chặn. Chưa có yêu cầu xóa tài khoản/Workspace, nên đây là phương án cần review, chưa có endpoint xóa được đề xuất triển khai hôm nay. Trước khi bổ sung xóa/chuyển quyền/rời Workspace cần chốt quy tắc Admin cuối cùng, Board/Card phụ thuộc và dữ liệu lưu giữ.

## 6. Phần xác thực mở rộng cần chốt phạm vi

Các yêu cầu sau có trong file nên không được tự loại bỏ. Chỉ triển khai sau khi xác nhận phạm vi Sprint và cách quản lý xác thực của dự án; nếu dùng dịch vụ auth bên ngoài, tránh tự xây thêm kho mật khẩu/token trùng chức năng.

### Google

Nếu nhóm tự quản lý liên kết: đề xuất bảng `user_identities` gồm `id UUID PK`, `user_id UUID NOT NULL FK users`, `provider TEXT NOT NULL`, `provider_subject TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`. UNIQUE (`provider`, `provider_subject`); index `user_id`. Với Google, provider_subject là định danh ổn định từ bên cung cấp đã được backend xác thực. Đề xuất ON DELETE CASCADE từ user sang identity sau khi quy trình xóa tài khoản được chốt.

Không tự liên kết tài khoản chỉ vì email giống nhau. Cần chốt quy trình liên kết được xác thực và cách xử lý đăng ký Google trùng email. Scenario đăng nhập bằng Google chưa liên kết hiện yêu cầu báo lỗi, nên luồng đăng nhập đó không được tự tạo tài khoản; luồng đăng ký Google là luồng riêng.

### Xác minh email và đặt lại mật khẩu

Nếu tự triển khai: đề xuất bảng `user_action_tokens` gồm `id UUID PK`, `user_id UUID NOT NULL FK users ON DELETE CASCADE`, `purpose TEXT NOT NULL` (CHECK `verify_email` hoặc `reset_password`), `token_hash TEXT NOT NULL UNIQUE`, `expires_at TIMESTAMPTZ NOT NULL`, `used_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`. Index (`user_id`, `purpose`); CHECK `expires_at > created_at`.

Chỉ lưu hash token, gửi token gốc qua liên kết cho người dùng. Khi dùng, kiểm tra đúng mục đích, chưa dùng, chưa hết hạn và tiêu thụ token trong transaction cùng thao tác cập nhật tài khoản; ngăn hai yêu cầu dùng đồng thời thành công. Chốt thời hạn, quy tắc gửi lại và vô hiệu hóa token cũ với Thuật/PO. Đổi mật khẩu thành công cần quyết định cách vô hiệu hóa các token đặt lại còn lại và phiên đăng nhập cũ.

Scenario quên mật khẩu yêu cầu cùng thông báo cho email tồn tại/không tồn tại. Xác minh email được mô tả tùy chọn: cần cấu hình rõ trạng thái bật/tắt và hành vi đăng nhập sau đăng ký. Không gán mặc định “đã xác minh” cho tất cả tài khoản để né yêu cầu.

### Phiên đăng nhập / refresh token

Hai file chưa đủ thông tin để chốt JWT/session, thời hạn, refresh token hay cơ chế thu hồi. Thuật chịu trách nhiệm đề xuất theo PBI-006 và repo. Chưa thêm bảng session/refresh token vào thiết kế lõi; điều này không có nghĩa thiết kế đã hoàn tất phần bảo mật token.

## 7. Các điểm cần PO/nhóm xác nhận

| Điểm cần chốt                                   | Phương án đề xuất để review                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Sprint 1 có Google/đăng ký/quên mật khẩu không? | Chốt từng nhóm scenario; giữ ghi nhận toàn bộ yêu cầu                                      |
| Tự quản lý auth hay dùng dịch vụ auth?          | Đối chiếu kiến trúc repo trước chọn schema mật khẩu/identity/token                         |
| Xác minh email có bật không?                    | Chốt cấu hình và điều kiện được đăng nhập sau đăng ký                                      |
| Email khác hoa thường có cùng tài khoản?        | Chuẩn hóa trim/lower và UNIQUE theo cùng quy tắc                                           |
| Mô tả Workspace có bắt buộc không?              | Đề xuất không bắt buộc                                                                     |
| Tên Workspace hợp lệ và có được trùng?          | Cho tiếng Việt; chưa ép duy nhất; chốt giới hạn/regex                                      |
| Vai trò áp dụng ở Workspace hay Board?          | Schema hiện đề xuất ở Workspace; cần file PBI-009 xác nhận, tránh bỏ sót quyền riêng Board |
| Có xóa tài khoản/chuyển Admin/rời Workspace?    | Chưa triển khai; chốt Admin cuối cùng và dữ liệu phụ thuộc trước bổ sung                   |

## 8. Đối chiếu và ca kiểm tra khi triển khai

Đây là danh sách cần kiểm tra sau khi có migration/API; chưa có ca nào được chạy với database trong nhiệm vụ thiết kế này.

1. Tạo tài khoản hợp lệ; DB chỉ có hash; API/log không trả hash hoặc token bí mật.
2. Hai yêu cầu đăng ký cùng email đồng thời: chỉ một tài khoản được tạo.
3. Email khác khoảng trắng/hoa thường bị xử lý theo quy tắc nhóm đã duyệt.
4. Mật khẩu sai hoặc email không tồn tại trả cùng thông báo theo scenario.
5. Một user tham gia hai Workspace với hai vai trò khác nhau; không bị lẫn quyền.
6. Tạo Workspace thành công có membership Admin và trả 201.
7. Tạo membership lỗi: không còn Workspace tạo dở.
8. Thêm trùng membership bị chặn; tham chiếu user/Workspace không tồn tại bị chặn.
9. Danh sách chỉ chứa Workspace người dùng có membership; không lộ Workspace người khác.
10. Tên rỗng/toàn khoảng trắng bị chặn; ký tự đặc biệt và tiếng Việt theo quy tắc được duyệt. Backend cũng phải kiểm tra khi gọi API trực tiếp, dù scenario hiện mô tả frontend chặn gửi.
11. Nếu bật Google/email/token: kiểm tra provider_subject trùng, tài khoản chưa liên kết, email chưa xác minh, token sai mục đích/hết hạn/dùng lại/được dùng đồng thời.

## 9. Ghi chú BDD và bàn giao

`dang_nhap.feature` hiện có ba khối Feature (đăng ký, đăng nhập, quên mật khẩu) trong một file và dấu hai chấm sau Given/When/Then/And. Khi chuẩn bị chạy bằng parser Gherkin, cần tách mỗi Feature sang file riêng và chuẩn hóa step keyword; chưa sửa các file gốc trong lần thiết kế này. Cần thêm scenario xác nhận mật khẩu không khớp, trường bắt buộc và các điểm biên sau khi PO duyệt.

Đã rà soát tĩnh thiết kế với 16 scenario xác thực và 4 scenario Workspace trong hai file nguồn. Thiết kế lõi bao phủ dữ liệu tài khoản và membership; các luồng mở rộng được ghi nhận rõ nhưng cần chốt phạm vi. Chưa kiểm tra tích hợp với repo, chưa chạy SQL, unit test hay E2E.

Bàn giao cho Thuật: review tên cột và quan hệ, chốt cách xác thực/phiên/token, cập nhật kế hoạch API dựa trên thiết kế đã thống nhất. Sau khi nhóm duyệt, đối chiếu AGENTS.md rồi mới viết migration theo công cụ của repo.

Khi đưa tài liệu vào PR: ghi `Refs #44` và `Refs #25` nếu PR chỉ hoàn thành thiết kế, tránh đóng toàn bộ Issue chức năng bằng Closes. Cập nhật tiến độ thiết kế trong Issue; giữ PBI đang thực hiện cho đến khi đáp ứng đầy đủ điều kiện hoàn thành.
