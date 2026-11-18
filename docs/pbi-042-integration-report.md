# PBI-042 — Báo cáo kiểm thử tích hợp thực tế

**Kết luận:** FE sẵn sàng tạo PR cho phạm vi Quên/Đặt lại mật khẩu đã kiểm tra với BE commit `18d6676`. Lượt hợp lệ đạt **16/16 ca tích hợp xuyên suốt**, **18/18 test tích hợp BE** và **32/32 test unit FE**; lint/typecheck FE pass. Không phát hiện lỗi chức năng cần sửa trong các ca yêu cầu. Không tạo PR, commit hoặc push trong lượt này.

## Môi trường và phạm vi bằng chứng

- Ngày chạy: **18/11/2026**, múi giờ Asia/Saigon. Lượt dùng để kết luận: `04efd687594d`, từ 00:43:45 đến 00:45:38.
- FE: nhánh `feature/pbi-Quen-Dat-lai-mat-khau-042-fe`, HEAD `26ce259`, bao gồm các thay đổi chưa commit có sẵn.
- BE: checkout detached riêng tại [`.cache/pbi042-be`](../.cache/pbi042-be), commit `18d6676393af4294b6f155326901a3d140fefdea`; working tree BE sạch sau kiểm thử.
- Chrome headless thật, context mới độc lập, desktop 1200×850. Không dùng `page.route`, `route.fulfill`, mock response hoặc cache phiên của người dùng cho lượt xuyên suốt.
- FE Vite tại `http://localhost:51042`, proxy tới Fastify thật trên `127.0.0.1:31042`. Vite có `envDir: false`.
- Backend dùng `buildApp`, repository PostgreSQL và email worker/SMTP sender của BE. Bootstrap test cấp các dependency Auth/Workspace cần thiết; không chạy entrypoint có nạp cấu hình môi trường từ file. Không sửa source BE.
- PostgreSQL **18.7**, cluster riêng, trust chỉ trên loopback `127.0.0.1:55442`. Đã kiểm tra địa chỉ server, cluster name và data directory trước khi bootstrap/seed. Không dùng Supabase hoặc DB/dữ liệu thật.
- Schema DB mới được bootstrap bằng chín SQL theo hướng dẫn local, kết thúc ở `0008_password_reset.sql`. Đây là bootstrap kiểm thử local, không phải xác nhận migration/deploy trên DB đang tồn tại.
- Mailpit **v1.34.0**, tải từ release chính thức; SMTP `127.0.0.1:11042`, API/inbox `127.0.0.1:18042`. Đọc thư thực qua Mailpit API rồi điều hướng tới link bằng Chrome. Email không được gửi ra Internet.
- Tài khoản tổng hợp có email thuộc `example.invalid`, đã xác minh. Mật khẩu và khóa được sinh trong bộ nhớ; bằng chứng không chứa mật khẩu, token reset, JWT, cookie hoặc khóa.
- Lượt kết luận vô hiệu hóa hai lời gọi `dotenv` trước khi chúng thực hiện đọc file, đồng thời có guard chặn đọc `.env` ở tầng filesystem. Chi tiết nằm trong `setup.environment` của bằng chứng JSON.

## Kết quả từng trường hợp

Mỗi ID dưới đây tương ứng một mục trong [bằng chứng JSON đã lọc bí mật](../.cache/pbi042-integration/results.json). Cột HTTP là request thật tới BE, không phải mock. Các ca FE chặn submit được đối chiếu số request.

| ID | Trường hợp | Kết quả | Quan sát và bằng chứng thực tế |
| --- | --- | --- | --- |
| I00 | Đăng nhập ban đầu, hỗ trợ envelope BE | **Pass** | Chrome gửi login và nhận HTTP 200; FE nhận `data.user`/`data.accessToken`, vào giao diện đã đăng nhập. Tạo được hai refresh-session family trước reset để thử thu hồi. |
| I01 | Email sai định dạng | **Pass** | FE hiện lỗi email hợp lệ; **0 request** forgot-password được gửi. |
| I02 | Email tồn tại nhận thư | **Pass** | HTTP 200; Mailpit nhận đúng một thư ở bước này, đúng người nhận tổng hợp và tiêu đề “Đặt lại mật khẩu FlowBoard”. DB có email job `sent`, payload mã hóa đã được xóa; link đúng origin/path. **Không suy ra delivery chỉ từ HTTP 200.** |
| I03 | Email không tồn tại | **Pass** | HTTP 200 với body giống hoàn toàn ca tồn tại; FE cùng thông báo chung. Mailpit có **0 thư** cho email vắng mặt và DB có **0 email job** cho địa chỉ đó. |
| I04 | Mật khẩu yếu | **Pass** | FE hiện lỗi độ dài; **0 request reset**. `auth_version` vẫn 0, token chưa bị consume. Token của link hợp lệ đã được xóa khỏi thanh địa chỉ sau khi FE đọc. |
| I05 | Xác nhận mật khẩu lệch | **Pass** | FE hiện lỗi xác nhận; **0 request reset**. `auth_version` vẫn 0, token chưa bị consume. |
| I06 | Link hợp lệ, reset thành công | **Pass** | Reset HTTP 200; DB `auth_version` tăng 0→1, đúng một token được consume. FE tự về `/login`, hiện thông báo thành công và form đăng nhập. Có [ảnh màn hình thực tế](../.cache/pbi042-integration/run-04efd687594d/reset-success.png), không chứa bí mật. |
| I07 | Thu hồi các phiên cũ | **Pass** | Hai access token cũ **vẫn còn hạn** đều nhận HTTP 401 ở API được bảo vệ; refresh cũ nhận 401; DB còn **0 refresh row chưa revoke** tại thời điểm kiểm tra, trước login mới. Reload browser đang giữ phiên cũ tự về đăng nhập. |
| I08 | Đăng nhập bằng mật khẩu mới | **Pass** | Login từ form FE nhận HTTP 200; giao diện đã đăng nhập xuất hiện; envelope BE được FE xử lý đúng. |
| I09 | Mật khẩu cũ bị từ chối | **Pass** | Thử một lần từ form đăng nhập ở context mới; HTTP 401 và lỗi đăng nhập hiển thị. |
| I10 | Refresh envelope và retry của API client FE | **Pass** | Gọi API client thật trong browser với access cố ý không hợp lệ để tạo 401. Cookie phiên mới gọi refresh thật nhận 200, FE đọc access token trong envelope và retry API thành công. Không mock response. |
| I11 | Link thiếu token | **Pass** | FE hiện link không hợp lệ và không có form nhập mật khẩu mới. |
| I12 | Token sai | **Pass** | Dùng token ngẫu nhiên có định dạng canonical; reset thật nhận HTTP 400, FE hiện lỗi link; `auth_version` không đổi. |
| I13 | Token đã dùng | **Pass** | Mở lại đúng link đã reset thành công và submit; HTTP 400, FE từ chối, `auth_version` không đổi. |
| I14 | Token hết hạn | **Pass** | Xin link thứ hai qua SMTP thật; chỉ làm cũ `created_at`/`expires_at` của token tổng hợp trong DB local riêng. Submit từ Chrome nhận HTTP 400, FE hiện lỗi và `auth_version` không đổi. **Không chờ đủ 20 phút thời gian thực; không dùng clock mock.** |
| I15 | Vượt giới hạn, chạy sau cùng | **Pass** | Trong chuỗi live của cùng email: request forgot thứ ba còn nhận 200, request thứ tư nhận **429**; có `Retry-After` hợp lệ và FE hiện thông báo gửi quá nhiều yêu cầu. Các ca trước không bị quota này chặn. |

Tổng lượt xuyên suốt dùng kết luận: **16 Pass, 0 Fail, 0 Blocked**.

## Kiểm tra tự động bổ sung và phân biệt mock

| Nhóm kiểm tra | Cách chạy thực tế | Kết quả | Giới hạn diễn giải |
| --- | --- | --- | --- |
| FE unit/schema/store/service | Vitest từ package web, filter `src/features/auth`, reporter JSON | **32 passed, 0 failed, 0 skipped** | Dùng jsdom/mock API theo test hiện có; không dùng nhóm này để chứng minh DB, SMTP hoặc delivery thật. |
| FE lint | `npm.cmd --prefix apps/web run lint` | **Pass**, exit 0 | Không sửa source để đạt kết quả này. |
| FE typecheck | `npm.cmd --prefix apps/web run typecheck` | **Pass**, exit 0 | Kiểm tra package web hiện tại. |
| BE PostgreSQL + SMTP/Mailpit | Compile bằng `tsc -p tsconfig.scripts.json`, chạy `.cache/script-tools/scripts/test-pbi042-local.js --mailpit` tại package API của checkout BE | **18 passed, 0 failed**, ca Mailpit được bật | Suite BE hiện có dùng HTTP adapter qua `app.inject` với DB PostgreSQL thật; một ca dùng SMTP/Mailpit thật. Không gộp thành test browser FE. Launcher tự tạo và dọn cluster riêng, tách biệt cluster của lượt browser. |
| Browser mock specs hiện có | Không chạy lại hai spec password-recovery mock trong lượt này | **Chưa chạy** | Không lấy kết quả từ các lượt cũ. Luồng browser thật được kiểm tra bằng runner riêng của lượt này. |

Suite BE bổ sung bao gồm các kiểm tra transaction, concurrency, quota và thu hồi phiên. Kết quả 18/18 được lấy từ lượt thực tế; không coi test skip là pass. Mailpit dành cho suite bổ sung được tạo riêng ở cổng mặc định 1025/8025 sau khi xác nhận hai cổng trống.

## Lỗi môi trường và các lượt bị loại

1. **Đường dẫn Unicode của initdb trên Windows:** khởi tạo cluster dưới đường dẫn workspace có dấu bị `Invalid argument`. Đã chuyển riêng data directory và log PostgreSQL sang thư mục tạm ASCII; không thay schema hay code sản phẩm.
2. **Side effect nạp dotenv:** trong lượt live đầu, import `apps/api/src/db/db.ts` của BE tự gọi `dotenv` và đã nạp file môi trường. Điều này vi phạm yêu cầu không đọc `.env`; lượt đó được đánh dấu loại khỏi kết luận trong [kết quả lượt bị loại](../.cache/pbi042-integration/discarded-run-results.json). Các pool của lượt đó vẫn được cấp cấu hình PostgreSQL local và kiểm tra danh tính; không dùng DB ngoài. Sau khi phát hiện, runner được bổ sung cơ chế vô hiệu hóa dotenv và guard đọc file, rồi **chạy lại toàn bộ 16 ca**. Báo cáo chính chỉ dùng lượt có guard.
3. **Cách gọi công cụ kiểm thử ban đầu:** gọi launcher TypeScript trực tiếp không thay thế script build launcher đã công bố; lần sau đã compile và chạy launcher JS đúng cách, đạt 18/18. Việc gọi lint/typecheck trong môi trường con lọc biến Windows ban đầu không thành công; hai script sau đó được chạy trực tiếp bằng npm và exit 0. Những lỗi runner này không được ghi thành lỗi FE/BE và không được tính pass.

Không sửa test để bỏ assertion hoặc che lỗi. Không sửa source BE, FE hoặc API client trong lượt kiểm thử này.

## Bảo toàn thay đổi và dừng dịch vụ

- Đối chiếu SHA-256 của **15 file FE** đã ghi nhận trước khi dựng môi trường: **0 file thay đổi**.
- Giữ nguyên nhánh FE và HEAD `26ce259`; checkout BE vẫn ở commit `18d6676`, không có tracked/untracked changes bên trong checkout đó.
- Chrome/context, FE Vite, Fastify/email worker, PostgreSQL và các process Mailpit do runner tạo đã được dừng.
- Đã thử bind lại thành công cả bảy cổng 1025, 8025, 11042, 18042, 31042, 51042 và 55442 sau khi dừng. Không tắt process lạ.
- Checkout và bằng chứng dưới `.cache` được giữ lại; cluster browser ở thư mục tạm được dừng, không tự xóa đệ quy. Cluster riêng do launcher test BE tạo đã được launcher dọn và xác nhận xóa.
- File bàn giao mới trong thư mục tài liệu: báo cáo này. Các file FE chưa commit và tài liệu có sẵn của người dùng được giữ nguyên. Không commit/push/tạo PR.

## Phần chưa được xác nhận

- Chưa chờ TTL 20 phút tự trôi; nhánh hết hạn đã kiểm tra bằng timestamp thật quá hạn trong DB local riêng.
- Lượt browser xuyên suốt dùng Chrome desktop; chưa kiểm tra browser khác, mobile hoặc audit accessibility đầy đủ trong lượt này.
- SMTP đã kiểm tra bằng Mailpit local; chưa xác nhận giao thư qua nhà cung cấp email bên ngoài, TLS production hoặc triển khai migration lên DB đang tồn tại.

**Quyết định:** không có lỗi chức năng PBI-042 đang chặn FE tạo PR theo các ca yêu cầu. Kết luận áp dụng cho FE hiện tại kết hợp BE `18d6676` và môi trường kiểm thử nêu trên; không suy diễn thành xác nhận production deployment.
