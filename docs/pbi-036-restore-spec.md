# PBI-036 — Đặc tả khôi phục cơ sở dữ liệu

## Yêu cầu nghiệp vụ và tích hợp

**Trạng thái: BLOCKED, chưa đủ điều kiện bàn giao.** Xem [bảng đối chiếu AC và
đề xuất contract snapshot counts](pbi-036-gap-analysis.md). Theo yêu cầu rà soát
bổ sung, số lượng COPY trong chính archive chỉ là kiểm tra nhất quán nội bộ;
không thay thế số liệu nguồn độc lập, đáng tin cậy tại cùng snapshot backup.

Khôi phục bản sao lưu định dạng custom mới nhất đã được xác minh của PBI-004 từ
bucket riêng tư trên Supabase Storage. Tái sử dụng quy tắc sắp xếp khóa đối tượng,
manifest phiên bản 1 và bộ kết nối HTTP của PBI-004. Không tạo bản sao lưu mới rồi
dùng làm bằng chứng cho diễn tập khôi phục từ bucket thật. Chưa truy cập được
Issue #19 qua web/gh; bản yêu cầu người dùng cung cấp là căn cứ triển khai trong
khi chờ đối chiếu độc lập.

## Phân rã chức năng và thuật toán
Tìm bản sao lưu: đọc toàn bộ các trang danh sách bằng `verifiedKeys` của PBI-004;
sắp xếp theo thời gian UTC trong khóa đối tượng, mã lần chạy và số lần thử dạng
số. Metadata không hợp lệ hoặc bản sao lưu mới nhất bị hỏng đều dẫn đến thất bại;
không tự chuyển sang bản cũ. Tải manifest và tệp sao lưu, kiểm tra kích thước khác
không, SHA-256 và dấu hiệu định dạng `PGDMP`, sau đó dùng `pg_restore` kiểm tra tệp.

Kiểm tra tính hợp lệ: phiên bản major của công cụ PostgreSQL phải không thấp hơn
phiên bản tạo tệp sao lưu và phiên bản máy chủ; phiên bản major của máy chủ đích
phải không thấp hơn máy chủ nguồn. Giai đoạn đầu chỉ hỗ trợ extension tích hợp
`plpgsql`; extension khác bị chặn trước khi ghi dữ liệu, chờ bộ xử lý tương thích
được review.

## Luồng khôi phục và cơ chế bảo vệ cơ sở dữ liệu
Chỉ hỗ trợ PostgreSQL tạm thời dành riêng cho kiểm thử, kết nối qua địa chỉ
loopback. Từ chối tham số truy vấn ghi đè cấu hình trong URI, máy chủ từ xa và
cấu hình mơ hồ trước khi kết nối. Kiểm tra địa chỉ/cổng máy chủ thực tế, role,
tên database, tên cluster, đường dẫn chuẩn hóa của `data_directory` nằm dưới thư
mục tạm của hệ điều hành và dấu xác nhận ngẫu nhiên trong comment của database
do trình khởi chạy tạo ra. Database không được có đối tượng quan hệ, hàm/thủ tục,
kiểu dữ liệu, schema do người dùng tạo hoặc extension bổ sung. Kiểm tra lại ngay
trước khi chạy `pg_restore`. Sử dụng `--single-transaction --exit-on-error
--no-owner --no-acl`; không dùng `--clean` hoặc `--create`. Cluster tạm phải được
dành riêng và kiểm soát độc quyền cho diễn tập; các kết nối đồng thời không đáng
tin cậy nằm ngoài phạm vi hỗ trợ của quy trình local này.

## Phương án kiểm chứng dữ liệu và xác thực
Manifest phiên bản 1 chưa có số lượng bản ghi nguồn độc lập. Cơ chế hiện tại dùng `pg_restore --data-only` trích
xuất dữ liệu COPY dạng văn bản từ chính tệp sao lưu đã được xác minh mã băm.
Đếm các dòng COPY vật lý; ký tự xuống dòng đã được escape vẫn nằm trong một dòng
dữ liệu. Mỗi bảng `users`, `workspaces`, `boards`, `cards` phải có đúng một khối
COPY hoàn chỉnh trong schema `public`. Dữ liệu dạng INSERT hoặc cấu trúc phân vùng
chưa được hỗ trợ phải trả `BLOCKED`, không tự gán số bản ghi bằng không. Đối chiếu
toàn bộ số lượng bản ghi và kiểm tra các quan hệ theo schema thực tế:
`users ← workspaces ← boards ← lists ← cards`. Khởi động FlowBoard Fastify API
thật, sử dụng lớp truy cập PostgreSQL của ứng dụng, đăng nhập bằng Argon2 và truy
xuất hồ sơ qua API yêu cầu xác thực. Thiếu tài khoản kiểm thử hoặc thành phần xác
thực cần thiết phải trả `BLOCKED`; không thay bằng xác thực giả lập.

Giới hạn đã xác định: expected lấy từ COPY chưa đáp ứng đầy đủ AC03. Hiện runner
vẫn có thể trả PASS kỹ thuật khi counts nội bộ khớp; không sử dụng trạng thái đó
để nghiệm thu. Cần evidence nguồn của đúng snapshot hoặc nâng contract PBI-004
theo thiết kế đã phân tích. Mở rộng PBI-004 và thay assertion nghiệp vụ đang chờ
Lead phê duyệt; chưa tự triển khai trong lượt rà soát này.

Smoke nghiệp vụ bổ sung dùng repository PostgreSQL thật, chọn workspace mà tài
khoản test đã có membership trong dữ liệu restore, gọi GET `/api/workspaces/:id`
bằng access token rồi đối chiếu id/name với DB restore. Không tạo workspace hoặc
membership sau restore để đạt PASS. Nếu không có workspace truy cập được, trả
BLOCKED; không lấy login/profile thành công làm bằng chứng API nghiệp vụ đã đạt.

## Ma trận kiểm thử

| Trường hợp | Yêu cầu kiểm chứng |
| --- | --- |
| TC01–05 | Sắp xếp theo số; bucket trống hoặc bị từ chối quyền; manifest sai; không tự chuyển sang bản cũ |
| TC06–10 | Kích thước, dấu hiệu định dạng, mã kiểm tra toàn vẹn, kiểm tra tệp sao lưu, phiên bản và extension |
| TC11–16 | Danh tính thực tế của môi trường tạm; từ chối đích từ xa, Staging, Production, không trống hoặc mơ hồ; không lộ thông tin nhạy cảm |
| TC17–21 | Khôi phục thật; tiến trình lỗi, gián đoạn hoặc quá thời gian; không kết nối được database |
| TC22–25 | Các bảng bắt buộc; số liệu khớp, không khớp hoặc thiếu bằng chứng tại thời điểm sao lưu |
| TC26–29 | API health, đăng nhập và truy xuất dữ liệu có xác thực thật; không thể kiểm chứng đăng nhập phải trả BLOCKED |
| TC30–32 | Thời gian thực hiện, báo cáo an toàn, trình khởi chạy và runbook có thể chạy lại trên môi trường cô lập |

## Rủi ro và phụ thuộc
Cần cài bộ công cụ PostgreSQL 18 và có quyền đọc/liệt kê đối tượng trong bucket
riêng tư. Supabase Storage sử dụng POST cho endpoint liệt kê chỉ đọc; không cần
quyền ghi/xóa đối tượng. SQL trong tệp sao lưu có thể được thực thi, vì vậy nguồn
phải đáng tin cậy và cluster local không được dùng chung tài nguyên. Khi chạm
giới hạn RAM hoặc đầu ra, quy trình phải dừng an toàn, không báo thành công.
Bộ kiểm thử phát triển không đọc bucket hoặc thông tin xác thực thật. Kiểm thử
storage bằng dữ liệu giả chỉ chứng minh tính tương thích; diễn tập Object Storage
thực tế vẫn chưa được kiểm chứng cho đến khi thực thi.

## Tiêu chí hoàn thành
Mã triển khai, kiểm thử và runbook là điều kiện cần nhưng chưa đủ. Trước khi tuyên
bố PBI-036 hoàn thành, phải có bằng chứng tải bản sao lưu từ bucket riêng tư thật,
khôi phục thành công vào môi trường cô lập, đối chiếu số lượng bản ghi của cả bốn
bảng, chạy API và đăng nhập thật, đồng thời chứng minh quy trình có thể thực hiện
lại. Ghi rõ `FAIL`, `BLOCKED` hoặc `NOT RUN` cho từng yêu cầu chưa được kiểm chứng.
Không tự động commit, push, tạo PR hoặc triển khai.
