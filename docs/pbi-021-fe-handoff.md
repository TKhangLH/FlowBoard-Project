# PBI-021 (#51) — FE tùy chỉnh cột Table View

> Bản bàn giao lịch sử của PBI-021. Xem [hợp đồng cột hiện tại](pbi-021-table-view-preferences.md) và [mã Table View](../apps/web/src/features/boards/table/README.md).

Triển khai trên `feature/PBI-021-customize-table-columns-fe`. Đối chiếu
`AGENTS.md`, `docs/features/table_view_customize_columns.feature` và contract đọc
bằng `git --no-pager show FETCH_HEAD:docs/pbi-021-table-view-preferences.md`.
Không merge BE, không thay contract/BDD, không commit/push.

## Hành vi

- GET preferences khi mở Table View, mở lại tab, đổi Board, đổi phiên tài khoản
  hoặc mở lại Table View sau F5. Dùng API client hiện có, Bearer, refresh và
  kiểm tra phiên; không cache preferences ở localStorage.
- Checkbox chỉ thay bản nháp; Hủy bỏ bản nháp. PUT khi Áp dụng, gửi toàn bộ
  `hiddenColumns`, loại trùng và chỉ cho phép `assignees`, `description`, `dueDate`.
  `[]` hiện lại mọi cột hiện có. Tên thẻ luôn hiện; List/Nhãn không gửi API.
- GET/PUT đều kiểm tra `{ data: { hiddenColumns } }`. Chỉ response PUT thành
  công mới thay cấu hình bảng. Khóa thao tác trong khi lưu; giữ nguyên bảng và
  bản nháp khi lỗi, bao gồm 503, lỗi mạng và response sai cấu trúc; thông báo:
  “Không thể lưu tùy chỉnh. Vui lòng thử lại sau.”
- GET lỗi có nút thử lại; chưa tải được cấu hình thì chưa cho lưu. Response
  của Board/phiên đã rời không được áp vào phiên hiện tại.

## Kiểm thử giả lập

- Vitest toàn FE: `node node_modules/vitest/vitest.mjs run` trong `apps/web`.
  Kết quả cuối cùng: 34 file, 475/475 test pass.
  Suite PBI-021 dùng fetch/HTTP giả lập, kiểm tra Áp dụng theo response, không
  áp dụng bản nháp sớm, Hủy, `[]`, ID trùng/ID lạ, cột bắt buộc, lỗi lưu,
  retry, GET lỗi, StrictMode, remount, cách ly Board/tài khoản và response muộn
  khi đổi riêng Board hoặc riêng tài khoản.
- Playwright: `node node_modules/@playwright/test/cli.js test
  e2e/table-view.spec.ts e2e/table-preferences.spec.ts` trong `apps/web`.
  Hai test dùng HTTP giả lập; test PBI-021 có `page.reload()` thật, mở lại Board
  và Table View, xác nhận GET lấy cấu hình đã lưu; kiểm tra 503 và hiện lại cột.
  Kết quả: 2/2 pass, exit code 0. Bước dọn webServer bị treo trên Windows;
  xác minh lại PID/command line của Vite test rồi dừng riêng tiến trình đó,
  Playwright kết thúc bình thường.
- Typecheck: `node node_modules/typescript/bin/tsc -b --noEmit` trong `apps/web`.
  Pass. Suite Table View cuối cùng: 43/43 pass, gồm 17 test mới PBI-021.
- Lint: `pnpm.cmd --filter web lint`; có cảnh báo sẵn ở
  `checklists/CardChecklists.tsx` (`react/set-state-in-effect`).
- Dependency FullCalendar đã có trong manifest/lockfile nhưng thiếu trong
  node_modules ban đầu. Khôi phục bằng install frozen lockfile, ignore scripts;
  manifest/lockfile không đổi.

## API thật và giới hạn nghiệm thu

**Chưa chạy test API thật.** Nhánh FE hiện tại chưa có route preferences trong
`apps/api/src`. Không merge BE, không đọc `.env`, thông tin đăng nhập hay dữ liệu
thật. Test giả lập không chứng minh lưu DB, quyền Board hay cách ly tài khoản
ở backend. Cần môi trường tích hợp có endpoint PBI-021 và dữ liệu tổng hợp để
nghiệm thu HTTP/DB thật: lưu, F5, đổi Board và đăng nhập tài khoản khác.

**Ca BDD “Hiển thị một cột đã bị ẩn trong Table View” với Mô tả chưa nghiệm thu
được.** `TableCard`/`tableCardSchema` và Table View hiện chỉ có Tên thẻ, List,
Người được gán, Hạn chót, Nhãn; không có dữ liệu `description`. FE cho chỉnh và
lưu ID `description` theo contract preferences, đồng thời hiển thị thông tin
Mô tả chưa có dữ liệu; chưa dựng cột giả hoặc lấy mô tả từ nguồn khác. Chưa thể
khẳng định bật lại Mô tả làm hiển thị dữ liệu. Contract/BDD giữ nguyên.
