# Đối chiếu lịch sử migration Auth và Workspace

Đây là quy trình đối chiếu chỉ dành cho môi trường local, theo nguyên tắc
dừng an toàn khi phát hiện sai lệch, dành cho PR #63. Tài liệu này không phải
là phê duyệt để chạy bất kỳ thao tác nào lên Supabase hoặc database đã triển
khai. Chưa rõ trạng thái triển khai `0000_initial.sql` của nhánh main. Trước khi
đối chiếu, hãy dừng các tiến trình ứng dụng ghi dữ liệu và các công cụ migration
khác. Sao lưu database và diễn tập trước trên một bản sao local có thể hủy.

## Bằng chứng được giữ lại và các lịch sử được hỗ trợ

- `apps/api/drizzle/0000_initial.sql` giống từng byte với tệp từ main
  `635dbe6`. Tệp có câu lệnh `DROP TABLE CASCADE`. Runner đối chiếu chỉ đọc
  hash của tệp làm bằng chứng và TUYỆT ĐỐI KHÔNG thực thi tệp này.
- Các tệp SQL Auth `0000_lush_nick_fury.sql` và `0001_old_the_spike.sql`
  vẫn giữ nguyên so với `7a2e861`.
- `drizzle/history/auth-journal.json` và `workspace-journal.json` lưu giữ các
  journal gốc tương ứng. Không chèn các mục lịch sử vào database.
- `drizzle/meta/_journal.json` ở thư mục gốc và các snapshot chứa lịch sử
  Auth/Workspace cùng schema Board/Card hiện tại, bao gồm labels, checklists
  và activity logs. Đây KHÔNG phải một lịch sử triển khai thống nhất. Không
  chạy Drizzle migrator tổng quát hoặc `drizzle-kit push` trên database hiện có
  để né các bước kiểm tra đối chiếu. Các kiểm thử PostgreSQL Auth hiện tại vẫn
  dùng journal gốc đó trong schema tạm thời rỗng của riêng chúng.
- Lệnh được hỗ trợ là `pnpm --filter @flowboard/api db:migrate`. Lệnh này dùng
  `src/db/reconcile.ts`, không chọn migration dựa trên timestamp của Drizzle.

| Baseline | Bằng chứng bắt buộc | SQL thực sự được chạy |
| --- | --- | --- |
| Rỗng | Catalog public rỗng; không có ledger/metadata lịch sử; không có schema, function hoặc type tùy chỉnh | Auth 0000 + Auth 0001 + 0002_workspace bổ sung |
| Auth | Chính xác hai dòng ledger với hash/timestamp gốc; catalog Auth chính xác | Chỉ 0002_workspace |
| Workspace main | Chính xác một dòng ledger với hash/timestamp gốc; catalog Workspace chính xác | Chỉ reconcile/workspace-to-auth.sql |
| SQL đã chạy thủ công / thiếu ledger | Không hỗ trợ đối chiếu tại chỗ | Không chạy gì; dừng |
| Lịch sử hoặc schema không đầy đủ, bị trộn, chỉnh sửa hoặc có thêm | Không hỗ trợ | Không chạy gì; dừng |

Timestamp lịch sử là `1793086805087`, `1793089913902` (Auth) và
`1793120000000` (Workspace). Chỉ chấp nhận hash của đúng SQL lịch sử, có tính
đến cách checkout xuống dòng LF hoặc CRLF của Git. Chỉ hash là chưa đủ: định
nghĩa catalog cũng phải khớp.

`drizzle/reconcile/baselines.json` đã commit chứa fixture chỉ gồm catalog, được
thu thập từ PostgreSQL 18 bằng cách thực thi các migration lịch sử thực tế
trên database local mới. Fixture kiểm tra kiểu/nullability/default của cột,
primary key và foreign key, định nghĩa CHECK và trạng thái validation, định
nghĩa/trạng thái sẵn sàng của index, relations, RLS cũng như các
policy/trigger/function/schema/type không mong muốn. Fixture không suy luận
baseline từ tên bảng và không dùng `IF NOT EXISTS` để che giấu sai lệch.
Khác biệt trong cách PostgreSQL định dạng catalog có thể khiến quy trình dừng
an toàn; trường hợp đó cần được review. Không tạo lại các chữ ký này từ
database đang cần được xác nhận.

Nhánh Workspace giữ nguyên default UUID hiện có của `users.id` trong main và
unique index độc lập cho slug. Nhánh Auth/database rỗng giữ nguyên `users.id`
không có default của Auth và dùng ràng buộc `UNIQUE` cho slug. Cả hai biến thể
catalog cuối đều được khai báo tường minh; không ghi đè default/index hiện có
chỉ để làm cho các snapshot giống nhau.

## Tính nguyên tử và chạy lại

Runner lấy transaction advisory lock, xác thực lịch sử và catalog, khóa các
bảng ứng dụng hiện có, xác thực lại, chạy các bước bổ sung đã chọn, kiểm tra
catalog cuối rồi ghi một receipt phiên bản 1 vào
`drizzle.flowboard_reconciliation`. Mọi thay đổi và receipt được commit cùng
nhau. Nếu có lỗi, thao tác sẽ rollback. Tuyệt đối không chỉnh sửa các dòng
`__drizzle_migrations` cũ. Với database rỗng, không tạo ledger Drizzle lịch sử;
receipt ghi lại quy trình đối chiếu thực sự đã chạy cùng hash của kế hoạch.

Chạy lại với cùng receipt, lịch sử và catalog cuối sẽ không làm gì. Nếu kế
hoạch hoặc catalog thay đổi, hay receipt không được nhận diện, quy trình sẽ
dừng. Các thay đổi schema tiếp theo cần một phiên bản/quy trình đối chiếu mới
đã được review; runner này không phải framework migration tổng quát cho tương
lai. Chỉ chạy `db:generate` không có nghĩa SQL được phép triển khai.

`0003_board_children_schema.sql` là migration Drizzle đã sinh và được ghi
trong journal cho boards, lists, cards, labels, checklists và activity logs.
`0004_card_due_date.sql` bổ sung `cards.due_date` bằng một migration tiến về
phía trước, cần thiết để các truy vấn Card hiện tại tương thích với schema.
Các kiểm thử tích hợp PostgreSQL áp dụng và xác minh migration này trên
database disposable.

`0005_gigantic_bucky.sql` bổ sung `card_assignees` và `card_comments`, hai bảng
đã có trong source schema và được các repository PBI-016/PBI-018 sử dụng nhưng
chưa có trong snapshot/migration trước đó. Migration này yêu cầu `cards`,
`boards`, `board_members` và `users` đã tồn tại đúng cấu trúc. Kiểm thử
PostgreSQL comments hiện tạo bảng trực tiếp từ source schema nên không chứng
minh migration đã được áp dụng.

Lệnh đối chiếu `db:migrate` được hỗ trợ không áp dụng migration 0003 hoặc
0004/0005; không áp dụng journal gốc lên database đã đối chiếu hoặc database
hiện có. Ảnh schema hiện tại không có Lists/Cards và một số bảng Board/Card,
nên chỉ áp dụng 0005 sẽ không sửa được lỗi bình luận: migration 0003 và 0004
cùng schema phụ thuộc cần được xác minh/applied trước. Vì vậy không được đưa
API Card/Comments/Due Date vào vận hành với schema thiếu các bảng Card/List,
`card_comments` hoặc cột `cards.due_date`. Việc bổ sung migration không tự động
sửa database đang chạy; áp dụng thay đổi cần quy trình triển khai riêng được
review và phê duyệt.

Advisory lock chỉ phối hợp các lần chạy của runner này. Cần dừng các công cụ
migration khác; đây không phải lock được chia sẻ với Drizzle migrator lịch sử.

## Lệnh và cấu hình local

Cung cấp biến môi trường trực tiếp cho tiến trình; quy trình không nạp `.env`:

- `NODE_ENV=development`, `AUTH_ALLOW_LOCAL_DATABASE=true` và `DATABASE_URL`
  trỏ tới database loopback có tên `flowboard_local_*`; hoặc
- `NODE_ENV=test`, `AUTH_ALLOW_LOCAL_DATABASE=true` và `AUTH_TEST_DATABASE_URL`
  trỏ tới database loopback có tên `flowboard_test_*`.

Không dán thông tin xác thực vào báo cáo hoặc commit. Guard của database cô lập
từ chối host bên ngoài và các query parameter trong chuỗi kết nối. CLI chỉ in
trạng thái baseline/thay đổi hoặc thông báo lỗi đã được làm sạch.

## SQL thủ công / baseline không được hỗ trợ: quy trình chuyển đổi

Lệnh hiện tại chủ ý không có tùy chọn `--assume-baseline`, sửa ledger hoặc ép
chạy. Database có cấu trúc tương tự nhưng không có lịch sử đáng tin cậy sẽ
không được chấp nhận.

1. Dừng các tiến trình ghi dữ liệu. Giữ bản sao lưu độc lập, bản xuất chỉ có
   schema, các tệp SQL triển khai gốc và metadata migration hiện có. Không chạy
   migration DROP lịch sử để tạo ledger giả, cũng không chèn hash/timestamp.
2. Trên bản sao local cô lập, so sánh catalog với baseline được hỗ trợ: kiểu
   dữ liệu, default, nullability, biểu thức CHECK, index, foreign key, RLS,
   trigger và mọi tham chiếu bên ngoài. Kiểm kê các bảng nằm ngoài năm bảng này.
3. Với quy trình chuyển đổi hiện được hỗ trợ, tạo một database local
   **hoàn toàn rỗng** riêng và chạy `db:migrate` trên đó. Việc này tạo receipt
   thực cho baseline rỗng.
4. Chuẩn bị mapping chuyển dữ liệu đã review, với cột tường minh và giữ nguyên
   ID. Chèn `users` trước, sau đó `workspaces`, rồi `workspace_members`; chỉ
   sao chép `login_attempts` và `refresh_tokens` khi cấu trúc nguồn và ngữ
   nghĩa phiên đã được xác minh. Ánh xạ rõ các bộ đếm còn thiếu thành `0` và
   timestamp khóa thành `NULL`; tuyệt đối không âm thầm bỏ trạng thái khóa hoặc
   phiên hiện có.
5. Chuyển dữ liệu trong transaction với các constraint đích được bật. Kiểm tra
   số dòng, ID, giá trị gốc, tham chiếu chủ sở hữu/thành viên, tính duy nhất
   của email đã chuẩn hóa và slug. Chỉ xử lý dữ liệu nguồn không hợp lệ khi đã
   được phê duyệt; không tắt constraint hoặc ghi đè dữ liệu để ép kiểm thử
   thành công. Rollback nếu có sai lệch.
6. Xác minh hoạt động Auth/Workspace trên database mới trước khi thực hiện
   cutover được phê duyệt riêng. Giữ nguyên nguồn để có thể rollback. Không
   sao chép ledger cũ hoặc tạo giả các mục lịch sử.

Quy trình chuyển dữ liệu/cutover này chỉ được mô tả cho người vận hành; chưa
được triển khai hay kiểm thử như một bộ chuyển đổi tự động. Nếu cần chuyển đổi
tại chỗ, hãy dừng lại và thiết kế một migration bổ sung riêng đã qua review cho
baseline thực tế; không nới lỏng điều kiện kiểm tra hoặc viết lại lịch sử đã áp
dụng.

## Kiểm chứng

`pnpm --filter @flowboard/api test:reconciliation` yêu cầu URL test local đã
được guard kiểm tra. Lệnh tạo các database tạm có tên duy nhất và dùng Drizzle
migrator lịch sử thật để tạo các dòng ledger lịch sử. SQL DROP lịch sử chỉ
được fixture builder thực thi sau khi xác minh database do fixture sở hữu đang
rỗng. Kiểm thử không giả lập baseline thành công bằng cách tạo các dòng ledger
giả.

Kiểm thử bao phủ nâng cấp từ trạng thái rỗng/Auth/Workspace; bảo toàn users và
các dòng workspace/membership hiện có; bảo toàn bộ đếm Auth, attempts và bản
ghi refresh; giữ nguyên ledger lịch sử; cấu trúc cuối; chạy lại; chạy đồng thời
và rollback khi thực sự gặp lỗi quyền PostgreSQL. Kiểm thử âm bao gồm thiếu
ledger, hash/default/CHECK/index bị đổi, trigger bổ sung và sai lệch sau đối
chiếu. Kiểm thử thiếu-ledger mô phỏng SQL chạy thủ công bằng cách chỉ xóa
metadata trong fixture dùng một lần, sau đó xác nhận runner thật từ chối mà
không thay đổi dữ liệu/schema.

11 kiểm thử PostgreSQL Auth hiện có và 7 kiểm thử nâng cấp SQL bổ sung có phạm
vi hẹp hơn, không thay thế các kiểm thử đối chiếu này. Không kiểm thử nào trong
số đó xác lập lịch sử triển khai hoặc trạng thái của database từ xa.
