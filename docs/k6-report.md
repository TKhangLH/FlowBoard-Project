# PBI-033 · Kiểm thử tải FlowBoard trên Staging

Kịch bản [pbi-033.k6.js](../pbi-033.k6.js) đăng nhập một lần cho mỗi VU, mở danh sách và chi tiết Workspace/Board, tải thẻ, tham gia Board qua WebSocket và di chuyển thẻ qua lại giữa hai cột trong lúc kết nối còn mở. Mỗi lượt tải tăng đến mức đích trong 1 phút, giữ trong 5 phút, rồi giảm trong 15 giây. Mức 1 VU là lượt kiểm tra cấu hình ngắn trước khi tăng tải.

## Chuẩn bị dữ liệu Staging

- Dùng Workspace riêng cho PBI-033. Tạo Board với hai cột kiểm thử và thẻ giả lập. Có thể chia bộ dữ liệu qua nhiều Board nếu cần. Ghi lại cách phân bổ vì nó ảnh hưởng đến tải WebSocket trên mỗi Board.
- Tạo một tài khoản kiểm thử đã xác minh cho mỗi VU. Tài khoản phải là thành viên Workspace và có quyền sửa thẻ trên Board. Mỗi tài khoản dùng một thẻ riêng, ban đầu nằm ở một trong hai cột chỉ định. 100 VU cần 100 tài khoản và 100 thẻ.
- Lưu mảng JSON dưới đây trong thư mục riêng ngoài repo. Các giá trị là ví dụ. Mỗi dòng dữ liệu ứng với một VU và kịch bản dùng các dòng đầu tiên tương ứng với mức tải.
- Dành các khóa vị trí có tiền tố `bzz` cho kịch bản trong các cột kiểm thử. Kịch bản cấp một khóa riêng cho mỗi VU và tái sử dụng khóa đó ở cả hai cột để tránh trùng vị trí khi nhiều VU ghi cùng lúc.

```json
[
  {
    "email": "pbi033-001@example.invalid",
    "password": "<mật khẩu tài khoản kiểm thử>",
    "workspaceId": "00000000-0000-4000-8000-000000000001",
    "boardId": "00000000-0000-4000-8000-000000000002",
    "listAId": "00000000-0000-4000-8000-000000000003",
    "listBId": "00000000-0000-4000-8000-000000000004",
    "cardId": "00000000-0000-4000-8000-000000000005"
  }
]
```

## Chạy trên Windows PowerShell

Chạy từ thư mục gốc FlowBoard. Chốt ngưỡng cùng nhóm trước khi chạy. Giá trị mặc định là tỉ lệ lỗi HTTP và tỉ lệ hành trình lỗi đều **dưới 1%** cho mỗi lượt. Hành trình lỗi khi một bước API sai, WebSocket không tham gia được Board hoặc phiên không di chuyển được thẻ.

```powershell
$env:BASE_URL = 'https://flowboard-api-staging.onrender.com'
$env:FRONTEND_ORIGIN = 'https://flowboard-staging.vercel.app'
$env:FIXTURES_FILE = 'C:\duong-dan-rieng\pbi033-fixtures.json'
$env:MAX_ERROR_RATE = '0.01'

# Chờ /health trả về trạng thái FlowBoard trước khi chạy k6.
Invoke-RestMethod "$env:BASE_URL/health"
$env:TARGET_VUS = '1'
k6 run .\pbi-033.k6.js
```

Sau khi lượt 1 VU đạt, chạy từng mức và xem kết quả trước khi tăng tiếp. Nếu Frontend Staging dùng tên miền khác, đặt FRONTEND_ORIGIN theo địa chỉ được API Staging cho phép. Render có thể mất khoảng một phút để khởi động lại dịch vụ miễn phí sau khi ngủ. [Giới hạn Render Free](https://render.com/docs/free)

```powershell
$env:TARGET_VUS = '10'
k6 run --summary-export "$env:TEMP\pbi033-10-summary.json" --out "json=$env:TEMP\pbi033-10-metrics.json" .\pbi-033.k6.js

$env:TARGET_VUS = '50'
k6 run --summary-export "$env:TEMP\pbi033-50-summary.json" --out "json=$env:TEMP\pbi033-50-metrics.json" .\pbi-033.k6.js

$env:TARGET_VUS = '100'
k6 run --summary-export "$env:TEMP\pbi033-100-summary.json" --out "json=$env:TEMP\pbi033-100-metrics.json" .\pbi-033.k6.js
```

Tính đỉnh WebSocket mở đồng thời mà máy chạy k6 quan sát được. Đổi mức tải trong tên file để xem từng lượt. Nếu có số liệu kết nối từ máy chủ, ghi cả hai giá trị vào báo cáo.

```powershell
$events = Get-Content "$env:TEMP\pbi033-50-metrics.json" |
  Select-String '"metric":"pbi033_ws_connections"' |
  ForEach-Object { $_.Line | ConvertFrom-Json } |
  Where-Object { $_.type -eq 'Point' } |
  Sort-Object { [datetimeoffset]$_.data.time }

$active = 0
$peak = 0
foreach ($event in $events) {
  if ($event.data.tags.event -eq 'open') { $active += 1 }
  else { $active -= 1 }
  $peak = [Math]::Max($peak, $active)
}
$peak
```

Lấy p95 tổng từ http_req_duration. Trong file số liệu, dùng tag name để phân tích p95 riêng của login, workspace_list, workspace_open, board_list, board_open, board_cards và card_move. Dùng ws_connecting cho thời gian thiết lập WebSocket. Chỉ số ws_sessions là tổng số phiên đã bắt đầu. [Các chỉ số k6](https://grafana.com/docs/k6/latest/using-k6/metrics/reference/)

Sau lượt cuối, xóa Workspace/dữ liệu và các tài khoản dành riêng cho PBI-033 theo quy trình Staging. Kịch bản chỉ di chuyển thẻ đã cấp sẵn. Nó không xóa dữ liệu.

## Kết quả

Chưa có lượt tải Staging cho PBI-033.

| Mức tải | p95 HTTP | Tỉ lệ lỗi HTTP | Tỉ lệ hành trình lỗi | Đỉnh WebSocket mở đồng thời | Đạt ngưỡng |
| --- | --- | --- | --- | --- | --- |
| 10 VU | — | — | — | — | — |
| 50 VU | — | — | — | — | — |
| 100 VU | — | — | — | — | — |

- Bản triển khai Staging và thời gian đo
- p95 theo thao tác và thời gian thiết lập WebSocket
- Số tài khoản và số VU trên từng Board
- CPU/RAM của Render, kết nối và tải cơ sở dữ liệu Supabase, mã lỗi theo từng thao tác
- Giới hạn gói Render/Supabase tại thời điểm đo, gồm cấu hình đang dùng và nguồn tham chiếu. [Render Free](https://render.com/docs/free) · [Gói Supabase](https://supabase.com/pricing)
- Nút thắt quan sát được và bằng chứng
- Vấn đề cần chuyển sang PBI-034
- Xác nhận đã dọn dữ liệu kiểm thử
