# PBI-045 — Frontend invitations

Nhánh: `feature/PBI-045-moi-thanh-vien-FE`.

## Cập nhật DB dev ngày 19/11/2026

- Xác định lỗi 503 của invitations bằng SQLSTATE `42P01`: kết nối API dev không tìm thấy bảng `invitations`.
- Sau khi người dùng xác nhận, đã kiểm tra catalog: hai bảng invitations chưa tồn tại; schema `public`, các bảng phụ thuộc, khóa UUID và quyền tạo/tham chiếu phù hợp.
- Đã áp dụng đúng `apps/api/drizzle/0008_invitations.sql` trong một transaction có giới hạn thời gian chờ khóa. Kiểm tra lại cột, constraint và index trước COMMIT, rồi kiểm tra metadata lần nữa sau COMMIT. Không sửa/xóa bản ghi cũ, không đổi cấu hình DB hoặc journal Drizzle.
- Script triển khai một lần và biên nhận chỉ chứa tên migration, checksum, thời gian, tên bảng và kết quả kiểm tra nằm trong `.cache` local. Việc áp dụng này chỉ xác nhận DB dev đang dùng, không xác nhận các môi trường khác đã triển khai migration.
- API health trả 200. Public preview với token tổng hợp không tồn tại trả đúng 410 qua API trực tiếp và proxy FE, thay cho 503 trước migration. Không dùng tài khoản, token hay bản ghi người dùng để kiểm tra.
- Bổ sung log `safeFailure` cho lỗi invitations; chỉ ghi mã allowlist, không ghi thông điệp/truy vấn/tham số DB. Có 8 test chẩn đoán mới; cùng 7 test validation đều pass. Typecheck API, lint phần thay đổi và diff-check pass.
- Kiểm chứng migration/API trên PostgreSQL 18.7 tạm: 20 test pass, 1 test SMTP skip do không bật Mailpit; cluster đã dừng và dọn. Chưa thay thế nghiệm thu modal trong phiên đăng nhập của người dùng hoặc SMTP giao thư.

## Phạm vi

- Board header và Workspace mở modal thành viên; role chính thức tải từ membership API trước khi cho thao tác.
- Board Admin mời `Member`/`Observer`; Workspace OWNER/ADMIN chỉ mời `MEMBER`.
- Nhập tối đa 50 email trước dedupe; trim/lowercase, giữ dấu chấm và `+tag`. Batch gửi một request; lỗi giữ nguyên toàn bộ input, hiện `details.email`. HTTP 201 chỉ báo tiếp nhận/hàng đợi, không báo SMTP đã gửi.
- Tạo link bằng API, Copy link và cho sao chép thủ công nếu clipboard thất bại. URL chỉ giữ trong modal, đóng modal sẽ mất; danh sách pending không lấy lại token.
- Thành viên/pending lấy dữ liệu API; đổi role, thu hồi lời mời và xóa thành viên có xác nhận. Board không tự xóa/hạ quyền bản thân; Workspace ADMIN không được quản lý role/xóa người khác. OWNER được quản lý theo API hiện hữu, không cho sửa thành viên OWNER.
- Public preview và authenticated accept dùng chung cho `/invite/:token` và `/invitations/accept?token=...`. Login/register dùng auth store hiện hữu; đăng ký không tự thêm người dùng trước khi accept thành công.
- Token được bỏ khỏi URL trước request, không ghi log/analytics/auth persistence; chỉ giữ trong bộ nhớ và sessionStorage của tab trong tối đa 30 phút để tiếp tục auth/reload. Xóa khi accept, 410 hoặc rời luồng. Trang có no-referrer; request invitation có no-store/no-referrer.
- Sau accept, thay URL bằng `/boards/{scopeId}` hoặc `/workspaces/{scopeId}`. Board đọc trực tiếp, không yêu cầu Workspace membership; role lấy lại từ API thành viên, không tự suy ra quyền quản trị.
- GET Board hiện chỉ trả id/name. Khi không có parent metadata trong store, Board destination giữ workspaceId rỗng như trạng thái chưa có metadata và không dùng nó gọi Workspace API. Luồng này dùng Kanban/store hiện hữu; không mở rộng contract BE hay bổ sung tải List/Card ngoài PBI-045.

## Kiểm thử

Các test mới dùng email `example.invalid` và dữ liệu tổng hợp. Không sửa test cũ, không nạp file môi trường.

- `invitationApi.test.ts`: transport mô phỏng, validation batch/role, envelope lỗi, public preview, refresh và session thay đổi.
- `invitations.test.tsx`: API mô phỏng, batch/pending, conflict, Copy link và fallback, xác nhận revoke, Board RBAC, Workspace ADMIN, hai dạng URL, continuation và StrictMode accept một lần.
- `e2e/invitations-real.test.tsx`: React/jsdom gọi HTTP thật đến production Fastify services/repositories và PostgreSQL tạm. Không stub response. Transport Node chỉ bổ sung Origin và resolve URL tương đối như trình duyệt; chặn origin ngoài API tạm. Password hashing của fixture được thay bằng hàm tổng hợp; đăng nhập/đăng ký vẫn đi qua Auth route/service thật. Email token chỉ lấy từ encrypted job thuộc fixture tạm; không đọc mailbox/dữ liệu thật.
- Runner tạo cluster riêng, kiểm tra marker/loopback/port/cluster, xóa cấu hình DB kế thừa khỏi child env, dừng cluster rồi kiểm tra đường dẫn trước cleanup. Không fallback DATABASE_URL, không chạy migration trên DB chia sẻ.
- Harness dùng Node Web Crypto/Uint8Array cho Jose khi chạy cùng jsdom, resolve URL tương đối và bổ sung Origin giống trình duyệt. Các phản hồi HTTP và truy vấn DB đều thật; không giả lập token, membership hay policy. Password hashing dùng adapter tổng hợp trong fixture; không tuyên bố kiểm thử Argon2.

Lệnh theo working directory ghi ở từng nhóm (dùng công cụ đã cài nếu pnpm launcher bị Access denied):

```powershell
# API + DB tạm; phải chạy với working directory apps/api
node --import tsx scripts/test-pbi045-fe-local.ts
# Preview API thật trên localhost:3001, DB tạm riêng và rỗng; không dùng tài khoản/dữ liệu thật.
node --import tsx scripts/test-pbi045-fe-local.ts --serve
node ../../node_modules/typescript/bin/tsc -p scripts/tsconfig.pbi045-fe.json

# FE; working directory apps/web
node node_modules/vitest/vitest.mjs run src/features/invitations
node node_modules/vitest/vitest.mjs run --maxWorkers=2
node ../../node_modules/typescript/bin/tsc -b --noEmit
node ../../node_modules/vite/bin/vite.js build

# Root repo
node node_modules/oxlint/bin/oxlint apps/web/src/features/invitations apps/web/e2e/invitations-real.test.tsx apps/web/e2e/invitations-real.vitest.config.ts apps/api/scripts/test-pbi045-fe-local.ts
git diff --check
```

## Giới hạn bàn giao

Preview local: FE tại `http://127.0.0.1:5173/`, API qua proxy localhost:3001. Bật runner với `--serve`, rồi dùng Đăng ký để tạo tài khoản tổng hợp, tạo Workspace/Board và thử mời thành viên. Tài khoản ở DB khác không có trong DB tạm này. Auth/Argon2, membership và invitation services là code hiện hữu; không bypass đăng nhập. DB chỉ tồn tại cho phiên preview, runner dọn khi nhận tín hiệu dừng bình thường. Không bật SMTP worker, nên email được đưa vào outbox nhưng không gửi đến hộp thư; dùng link chia sẻ để thử luồng nhận lời mời trong trình duyệt.

Đã kiểm tra sửa lỗi đăng nhập 502 bằng request đi qua FE proxy trên `http://127.0.0.1:5173`: FE 200, register 201, login 200, tạo Workspace/Board 201, đọc members 200, mời email 201, pending 200, tạo link 201, public preview 200, đăng ký người nhận 201 và accept 200 với đúng Board/role Observer. Toàn bộ dữ liệu tổng hợp, dùng Argon2/Auth thật và DB riêng đã xác minh marker/cluster. Không in credential/token. Typecheck runner, lint các script và diff-check pass. Đây là kiểm tra HTTP qua proxy; chưa thay thế nghiệm thu trình duyệt hoặc SMTP.

- Suite jsdom không thay thế kiểm tra trình duyệt thật về clipboard, focus/Escape, responsive hoặc việc SMTP giao email. FE thông báo lời mời đã vào hàng đợi, không khẳng định SMTP đã giao thư.
- Board invite không cấp quyền Workspace. FE mở `/boards/:id` bằng GET Board và membership Board trực tiếp. GET Board hiện chỉ có id/name, không trả workspaceId; FE không dùng parent chưa biết để gọi Workspace API. Sau khi mở Board, Kanban tái sử dụng luồng `useArchiveStore.refresh` hiện hữu (`readActiveBoard`/`readArchived`) để tải List/Card. Fixture tích hợp lời mời không dựng schema List/Card, nên chỉ nghiệm thu membership, role và điều hướng ở bước này, chưa nghiệm thu dữ liệu Board đầy đủ trên trình duyệt.
- `sessionStorage` giữ token trong cùng tab tối đa 30 phút để tiếp tục xác thực; không ghi vào auth persistence/localStorage/log. Token được bỏ khỏi URL ngay khi tiếp nhận, xóa khỏi continuation khi thành công, hủy hoặc nhận 410.
- Không sửa BE production, migration, policy hay test cũ; không commit/push/merge/PR.

## Mã và kiểm thử

Kết quả xác minh cuối:

| Kiểm tra | Kết quả |
| --- | --- |
| API adapter + UI PBI-045, transport mô phỏng | 19 test pass |
| React → HTTP thật → Fastify → PostgreSQL 18.7 tạm | 7 test pass, 0 skip |
| Hồi quy FE, `--maxWorkers=2` | 736 pass / 0 fail / 0 skip; JSON reporter 143 suite pass |
| Typecheck FE, API và runner mới | Pass |
| Oxlint các file mới/sửa | Pass, 0 warning |
| Build FE | Pass; warning bundle >500 kB và dynamic import auth |
| `git diff --check` | Pass |
| Git | Giữ nguyên nhánh FE-045; tất cả thay đổi chưa commit |

Suite HTTP thật xác minh batch/pending nguyên tử và 409 có email gây lỗi; đổi role/thu hồi; tạo URL/preview/revoked 410; hai dạng URL mời; login và register từ email invite rồi accept đúng role; mở Board khi không có membership Workspace; Workspace ADMIN chỉ mời MEMBER và mở đúng Workspace; đổi role/xóa thành viên có xác nhận và bảo vệ self Admin; sai email và Board Member bị từ chối theo policy thật. Kiểm tra DB xác nhận membership, pending/accepted và cleanup token; runner xác nhận dừng và dọn cluster.

Lượt hồi quy chạy nhiều worker đồng thời có một ca Checklist không tìm thấy nút trong thời hạn chờ. Giữ nguyên test: chạy riêng suite 11/11 pass, sau đó chạy toàn bộ với 2 worker 736/736 pass. Không kết luận test sai hay sửa timeout/kỳ vọng.

Launcher `pnpm.cmd` trả Access denied kể cả ngoài sandbox. Các kiểm tra dùng trực tiếp công cụ đã cài trong repo, không cài thêm dependency. Harness mới đã sửa các lỗi thiết lập ban đầu về URL/Origin Node fetch, Web Crypto/Uint8Array của jsdom và JSX automatic; kết quả 7 pass là HTTP/DB thật, không thay phản hồi bằng mock.

- [API client](../apps/web/src/features/invitations/invitationApi.ts), [modal](../apps/web/src/features/invitations/InviteMembersModal.tsx), [trang nhận lời mời](../apps/web/src/features/invitations/InvitationPage.tsx), [điều hướng scope](../apps/web/src/features/invitations/InvitationDestination.tsx).
- [Test API client](../apps/web/src/features/invitations/invitationApi.test.ts), [test UI](../apps/web/src/features/invitations/invitations.test.tsx), [React + HTTP thật + PostgreSQL tạm](../apps/web/e2e/invitations-real.test.tsx).
- [Runner riêng](../apps/api/scripts/test-pbi045-fe-local.ts), [config tích hợp](../apps/web/e2e/invitations-real.vitest.config.ts), [typecheck runner](../apps/api/scripts/tsconfig.pbi045-fe.json).
