# PBI-037 — rà soát XSS và phân quyền Frontend

**Trạng thái cuối: R1/P2 đã sửa và kiểm chứng; đủ điều kiện commit/mở Draft PR trong phạm vi FE đã nêu. Chưa commit/push/PR, chưa nghiệm thu BE/Staging.**

Ngày: 28/11/2026. Nhánh `feature/PBI-037-ra-soat-XSS-phan-quyen-FE`, nền `08a9d50`.
Đã đọc AGENTS, kiểm tra Git sạch ban đầu và fetch origin: main vẫn ở nền trên, PBI-034 chưa merge tại thời điểm đối chiếu. Không đưa session/realtime/Calendar/DnD của 034 vào nhánh này. Không đọc bí mật, kết nối dữ liệu thật, commit, push hay tạo PR.

## Nguồn yêu cầu và quyền

Giữ nguyên [Markdown](features/card_markdown.feature), [attachment](features/card_attachments.feature), [comment](features/comments.feature), [mention](features/comment_mention.feature), [phân quyền](features/phan_quyen.feature), [mời thành viên](features/invite_member.feature) và ma trận quyền sản phẩm.

| Phạm vi / vai trò | Đọc, tải attachment | Ghi Card / attachment | Sửa, xóa comment | Mời / quản lý thành viên |
| --- | --- | --- | --- | --- |
| Board Admin | Có | Có | Chỉ của mình | Có |
| Board Member | Có | Có | Chỉ của mình | Không |
| Board Observer | Có khi còn quyền đọc | Không | Không | Không |
| Không là thành viên Board | Không; không suy quyền từ Workspace/cache | Không | Không | Không |
| Role Board thiếu/sai | Policy mặc định từ chối; không tự nâng quyền | Không | Không | Không |
| Workspace OWNER / ADMIN | Quyền Workspace không cấp quyền Board | Theo membership Board riêng | Theo membership Board riêng | OWNER/ADMIN mời MEMBER; chỉ OWNER quản lý thành viên Workspace |

Các nút xem/điều hướng sidebar vẫn tồn tại cho Observer. Nút mutation ở header/sidebar bị ẩn hoặc vô hiệu hóa; tải file là thao tác đọc.

## Đường đi dữ liệu và bằng chứng

Quy ước test: **D** = [description store](../apps/web/src/features/boards/__tests__/pbi037Description.test.ts), **C** = [comments](../apps/web/src/features/boards/comments/pbi037Comments.test.tsx), **A** = [attachments](../apps/web/src/features/boards/attachments/pbi037Attachments.test.tsx), **P** = [UI quyền](../apps/web/src/features/boards/components/pbi037Permissions.test.tsx), **I** = [invitations](../apps/web/src/features/invitations/pbi037Invitations.test.tsx), **B** = [browser](../apps/web/e2e/pbi037.spec.ts). Các bộ test cũ được giữ nguyên.

| Bề mặt dữ liệu / thao tác | Nhập → API → render / bảo vệ | Test và kết quả đã ghi nhận |
| --- | --- | --- |
| Markdown mô tả | Textarea → PATCH Card/DTO → Board store → cùng CardDescription cho preview/xem; skipHtml, rehype-sanitize, URL transform mặc định | 30 test CardDescription cũ pass; B kiểm script, event HTML, SVG/iframe, mixed-case/entity/percent-encoding, link an toàn, tiếng Việt, code fence; preview/lưu/reload/mở lại |
| Tên file, tên uploader | File picker/drop → multipart/DTO → React text trong list, menu/aria, xác nhận; tên file trong alt/picker, thuộc tính download; cover dùng tên Card cho alt | A, B: tên HTML giả không tạo element/event; chữ `script`, `onerror`, dấu `&` vẫn nguyên văn; không escape hai lần |
| URL attachment | Endpoint signed URL → Zod HTTP(S), cấm username/password → ảnh/download; không lưu signed URL vào metadata | A: javascript/mixed-case/data/credentials/URL sai bị từ chối; HTTP(S) hợp lệ được giữ; lỗi URL sai thống nhất INVALID_RESPONSE 502 |
| Comment, tác giả, contentHtml | Composer → POST/PATCH → cardCommentSchema → React text/MentionText/Avatar; không dùng contentHtml để chèn HTML | C, B: payload ở nội dung/tên tác giả, sửa/xóa, mở lại/reload; không sinh iframe/img/script từ chuỗi |
| Gợi ý và metadata mention | Query encodeURIComponent → suggestion DTO → React text; chỉnh sửa giữ offset UTF-16; metadata response chồng lấn/vượt nội dung bị bỏ khi render | C, B và mention/contract cũ: composer/list/edit, chèn trước mention dịch offset, xóa comment; dữ liệu sai kiểu được chặn tại schema |
| commentId trong URL | URLSearchParams → so sánh dataset literal, giới hạn trong section; timer highlight có cleanup | C, B: dấu nháy/ngoặc và selector giả không bị diễn giải thành selector, không page error; đây là lỗi selector, chưa chứng minh XSS |
| Mô tả đang lưu | Guard trước request + theo dõi Board/quyền/description + auth options hiện có; bỏ response lỗi thời, kể cả đổi đi/rồi trở lại | D: đổi role/role sai/membership/Board/phiên/tài khoản/logout; 401/403 không thành công giả; B chờ response hoàn tất rồi kiểm UI |
| Comment đang ghi | Scope ghi đổi khi role/phiên/Board đổi; xóa draft/edit/xác nhận, giữ dữ liệu đọc khi chỉ đổi role; 401/403 khóa vùng ghi và báo lỗi | C, P, B và 21 test CardComments cũ; Admin/Member chỉ quản lý comment của mình |
| Attachment/cover đang ghi | Store theo dõi quyền cả khi UI không mounted; hủy pending khi mất quyền; UI kết hợp quyền ngữ cảnh modal và store; download kiểm lại quyền đọc sau await | A và bộ attachment cũ: pending/role/phiên/403/menu/xác nhận; B: cover và Observer download; không coi MIME phía FE là xác minh nội dung phía server |
| Phân công đang chờ | Operation sở hữu optimistic/response/rollback theo phiên, Board/Card, quyền và mảng assignees; cache mới vô hiệu hóa completion cũ; rollback chỉ trường còn sở hữu | R: 36/36; B bổ sung 8/8; valid failure rollback đúng, không ghi đè cache/field mới hoặc mở khóa operation mới |
| Menu/popover, mời thành viên | Reset trạng thái ghi theo role/ngữ cảnh; header mutation được guard; invite modal đóng khi scope/role/phiên đổi, không tự mở lại khi role phục hồi | P, I và invitations cũ; B: Admin/Member → Observer khi đang sửa/nhập/mở xác nhận/popover, sidebar đọc còn dùng được. P mock CardMembers/Labels/DueDate; bộ [R](../apps/web/src/features/boards/assignees/pbi037Assignees.test.tsx) và B mới dùng CardMembers thật để kiểm chứng callback/rollback phân công, R1 đã sửa |

## Lỗi đã sửa và phần giữ nguyên

- [useBoardStore](../apps/web/src/features/boards/stores/useBoardStore.ts): response mô tả cũ từng cập nhật state và báo success sau đổi quyền/Board/phiên; thêm guard áp dụng response và xử lý 403.
- [CardComments](../apps/web/src/features/boards/comments/CardComments.tsx): bỏ ghép URL vào selector; bỏ response ghi cũ, xóa trạng thái ghi khi hạ quyền/401/403, không refetch comment chỉ vì đổi role.
- [CardDetailsModal](../apps/web/src/features/boards/components/CardDetailsModal.tsx), [CardHeader](../apps/web/src/features/boards/components/CardHeader.tsx), [CardSidebar](../apps/web/src/features/boards/components/CardSidebar.tsx): đóng editor/menu ghi nhưng giữ nội dung đã lưu; giữ thông báo 403 khi editor bị tháo; khóa quyền ngữ cảnh cũ khi đổi phiên, không thay cơ chế session chung.
- [Attachment store](../apps/web/src/features/boards/attachments/attachmentStore.ts), [permissions](../apps/web/src/features/boards/attachments/attachmentPermissions.ts), [UI](../apps/web/src/features/boards/attachments/CardAttachments.tsx), [adapter](../apps/web/src/features/boards/attachments/attachmentApi.ts): kiểm quyền tại store/handler, đóng trạng thái ghi, chặn upload theo quyền modal và chuẩn hóa lỗi URL sai.
- [InviteMembersModal](../apps/web/src/features/invitations/InviteMembersModal.tsx): form cũ từng giữ quyền Admin hoặc hiển thị kết quả từ phiên cũ; ràng buộc vòng đời vào ngữ cảnh hiện tại.
- Giữ nguyên sanitizer Markdown, React text cho tên file/comment/tác giả, MentionText, URL allowlist và ma trận quyền. Chưa tái hiện JavaScript thực thi ở các bề mặt này; không dùng regex xóa từ khóa.

## Lịch sử kiểm thử trước sửa R1 và failure được bảo toàn

Lệnh dùng `pnpm.cmd` vì PowerShell chặn `pnpm.ps1`; đây là cùng CLI. Test chạy fixture/mock, không BE thật. Không thêm skip, giảm assertion, đổi timeout/worker hoặc sửa test hiện hữu.

| Lượt / command | Pass / fail / skip | Exit và nguyên nhân |
| --- | --- | --- |
| Nền hiện tại: Vitest description/detail/comments/attachments/Board permissions | 281 / 0 / 0, 19 file | 0; đối chiếu mới, không dùng lại số 208 lịch sử |
| Tái hiện trước sửa: D; C; A; P; I | D 7/9; C 1/4; A 9/3; P 0/3; I 0/2 (pass/fail) | Đều 1; response cũ, quyền/selector, URL TypeError, UI giữ trạng thái; fixture D đã bổ sung `title` đúng DTO trước kết luận |
| Nhóm 4 file từng báo 23/23, bổ sung 2 case review | 25 / 0 / 0 | 0; [targeted-final.log](../apps/web/node_modules/.cache/pbi037-evidence/targeted-final.log) |
| Full unit lượt đầu | 1109 / 13 / 0, 96 file | 1; 12 lỗi thiếu getServerSnapshot trong hook mới, 1 lỗi remount checklist thay DOM đọc. Sửa implementation; [unit-initial.log](../apps/web/node_modules/.cache/pbi037-evidence/unit-initial.log) |
| Hồi quy sau sửa hai nguyên nhân trên | 40 / 0 / 0, 4 file | 0; [regression-repair.log](../apps/web/node_modules/.cache/pbi037-evidence/regression-repair.log) |
| Guard attachment ngữ cảnh modal | Case mới fail trước sửa; sau sửa cả nhóm 97 / 0 / 0 | Tái hiện exit 1 (`-t` chỉ chọn case mới, 12 case khác không được chọn); sau sửa exit 0, [attachments-final.log](../apps/web/node_modules/.cache/pbi037-evidence/attachments-final.log) |
| Browser đầu, config tự quản server | 20 / 2 / 0 | 1 sau khi ngắt runner treo lúc thu hồi server Windows. Cả hai failure PATCH mention fixture thiếu displayName/isActive; trace giữ tại browser-initial |
| Browser sau sửa fixture, `--grep 'filename/author'` | 2 / 0 / 0 được chọn | 0; giữ nguyên assertion; [browser-filename.log](../apps/web/node_modules/.cache/pbi037-evidence/browser-filename.log) |
| Typecheck phát triển | Fail do test mới dùng `exact` không thuộc ByRoleOptions | Wrapper exit 1, tsc exit 2; sửa lời gọi query đúng API, [typecheck-initial.log](../apps/web/node_modules/.cache/pbi037-evidence/typecheck-initial.log) |
| `pnpm.cmd --filter web lint` cuối | Pass, 7 cảnh báo nền | 0; lint.log; không tắt rule |
| `pnpm.cmd --filter web typecheck` cuối | Pass | 0; typecheck.log |
| `pnpm.cmd --filter web test` cuối | 1123 / 0 / 0, 96 file | 0; test.log |
| `pnpm.cmd --filter web build` cuối | Pass | 0; build.log; cảnh báo chunk >500 kB, dynamic import không tách chunk và plugin timings |
| `pnpm.cmd --filter web exec playwright test --config playwright.pbi037.config.ts` cuối | 22 / 0 / 0 | 0; browser-final.log; có thêm assertion khóa upload sau đổi tài khoản |
| `git diff --check` cuối | Pass | 0; diff-check.log |
| Kiểm whitespace riêng cho file mới chưa stage | 11 file, 0 lỗi | 0; kiểm bằng PowerShell vì python.exe trên máy không chạy được |

Các lỗi thử nghiệm trung gian khác (mock-mode của case 403, JSDOM thiếu showModal, React key trùng, ref/effect lint mới) đã được sửa ở code/fixture mới; không đổi test cũ. Các log review-repro, review-repro-corrected, lint-initial giữ nguyên failure. Lượt full unit trước guard ngữ cảnh đã đạt 1122/1122, exit 0; không dùng kết quả đó thay lượt cuối.

## Browser, artifact và giới hạn

[Config riêng](../apps/web/playwright.pbi037.config.ts) kế thừa Chrome, một worker, timeout/assertion/trace của runner hiện tại. [Vite riêng](../apps/web/vite.pbi037.config.ts) dùng envDir=false, API URL loopback, không proxy BE. Khởi động bằng `node node_modules/vite/bin/vite.js --config vite.pbi037.config.ts` trong apps/web; sau test dùng `q` rồi xác minh cổng 4187 ngừng phục vụ.

Phạm vi browser: Chrome desktop 1400×900 và mobile emulation 360×740, không phải thiết bị thật. Payload chỉ đổi biến đánh dấu `window.__pbi037`; kiểm DOM/URL, marker trước reload và sau mở lại, page errors, console errors, request ngoài origin. Lượt trước sửa R1 có 22 diagnostics: marker đều 0, không page error/request ngoài origin/route ngoài fixture; có 2 console message HTTP 403 dự kiến, không lỗi console khác. Response muộn được chờ hoàn tất và qua frame tiếp theo trước assertion. Chưa chạy Firefox/WebKit hoặc browser 401; 401 được kiểm ở unit/transport giả lập. Server cuối đã thoát bằng `q` (exit 0), cổng 4187 ngừng phục vụ; runner cuối exit 0.

Log/trace/screenshot/diagnostics ở ngoài Git, **chưa đính kèm PR**:

- [pbi037-evidence](../apps/web/node_modules/.cache/pbi037-evidence/): log các gate, gate-exits.json, browser-initial chứa hai trace.zip/error-context của failure đầu; log các lượt xanh trước sửa cuối vẫn giữ riêng.
- [pbi-037-playwright](../apps/web/node_modules/.cache/pbi-037-playwright/): kết quả browser cuối, diagnostics.json từng case và safe-content.png ở hai viewport. Không sao chép ảnh/log thừa vào docs.

Các gate trước sửa R1 chỉ là lịch sử. Kết quả sau sửa R1 ở mục tiếp theo xác nhận bản source cuối; không dùng lại số 1123/22 để kết luận cho bản mới. Không kết luận nghiệm thu BE hoặc toàn bộ hệ thống. Không chứng minh BE trả 403, kiểm tra membership tại transaction, upload MIME/nội dung, storage URL/Content-Disposition/CSP hoặc email thật. Bỏ response cũ không hủy một ghi đã được server chấp nhận. Cần BE/Staging dùng fixture riêng xác minh các mục đó, quyền thu hồi trong lúc request đang xử lý và ảnh hưởng khi tích hợp PBI-034; không triển khai lại 034 tại đây.

## R1/P2 — đã sửa rollback muộn và kiểm chứng bản cuối

Nguyên nhân trước sửa: [CardMembers](../apps/web/src/features/boards/assignees/CardMembers.tsx) optimistic update rồi rollback `previous` vô điều kiện trong catch, kể cả khi [assigneeData](../apps/web/src/features/boards/assignees/assigneeData.ts) đã từ chối response lỗi thời. Root cause có từ `origin/main`; không phải phần sửa 034. Test dùng CardDetailsModal + CardMembers thật, API mock: pending phân công → Member thành Observer hoặc đổi tài khoản → cache mới `[fresh]` → response cũ làm cache thành `[]`.

Bản sửa gom optimistic/completion/rollback trong [toggleAssignee](../apps/web/src/features/boards/assignees/assigneeData.ts#L49). Operation sở hữu session revision hiện có, Board/workspace/Card, role, current Board, cancellation và đúng mảng `assignees` optimistic. Khi cache bị thay, quyền/phiên/ngữ cảnh mất hiệu lực hoặc component hủy scope, success/failure cũ đều bị bỏ qua; rollback chỉ đổi trường assignees còn do operation sở hữu. Pending map chặn gửi trùng trong cùng operation và finally cũ không xóa khóa của operation mới. [CardMembers](../apps/web/src/features/boards/assignees/CardMembers.tsx#L19) reset trạng thái theo Board/Card/role/phiên; [cleanup](../apps/web/src/features/boards/assignees/CardMembers.tsx#L40) hủy scope; [catch](../apps/web/src/features/boards/assignees/CardMembers.tsx#L68) không phát lỗi vào UI mới. Mounted/unmounted không phải guard duy nhất; valid failure vẫn rollback và báo lỗi.

[Regression mới](../apps/web/src/features/boards/assignees/pbi037Assignees.test.tsx) gồm 2 case tái hiện giữ nguyên assertion và 34 case bổ sung: success/failure muộn, hạ quyền/thu hồi rồi khôi phục, logout/login tài khoản khác, đổi Board/Card, unmount, cache refetch/realtime `[fresh]`, thao tác mới hoàn tất trước thao tác cũ, finally cũ không mở khóa thao tác mới, valid failure vẫn rollback, các field Card khác và duplicate request được bảo toàn. Có case đổi ngữ cảnh mà không thay cache để tránh chỉ kiểm guard ownership. Kiểm tra state/UI và số request, không chỉ spy guard. Không sửa test/BDD hiện hữu, timeout, worker hoặc ma trận quyền.

| Command / bằng chứng | Pass / fail / skip | Exit |
| --- | --- | --- |
| Hai test đỏ gốc [log review](../apps/web/node_modules/.cache/pbi037-review/late-rollback-final.log) | 0 / 2 / 0 | 1, trước sửa |
| `pnpm.cmd --filter web exec vitest run src/features/boards/assignees/pbi037Assignees.test.tsx` [trước sửa](../apps/web/node_modules/.cache/pbi037-evidence/assignees-before-fix.log) | 0 / 2 / 0 | 1; đưa nguyên assertion vào repo, fail đúng cache |
| `pnpm.cmd --filter web exec vitest run --config node_modules/.cache/pbi037-review/vitest.config.ts` [sau sửa](../apps/web/node_modules/.cache/pbi037-evidence/assignees-original-repro-after.log) | 2 / 0 / 0 | 0; test gốc ngoài Git không thay đổi |
| `pnpm.cmd --filter web exec vitest run src/features/boards/assignees/pbi037Assignees.test.tsx src/features/boards/assignees/assignees.test.tsx src/features/boards/components/pbi037Permissions.test.tsx` | 52 / 0 / 0, 3 file | 0; [assignees-targeted-final.log](../apps/web/node_modules/.cache/pbi037-evidence/assignees-targeted-final.log) |
| `pnpm.cmd --filter web exec playwright test --config playwright.pbi037.config.ts --output=node_modules/.cache/pbi-037-rollback-playwright` | 30 / 0 / 0 | 0; [browser-rollback-final.log](../apps/web/node_modules/.cache/pbi037-evidence/browser-rollback-final.log) |
| `pnpm.cmd --filter web lint` | Pass, 7 warning nền | 0; rollback-lint.log |
| `pnpm.cmd --filter web typecheck` | Pass | 0; rollback-typecheck.log |
| `pnpm.cmd --filter web test` | 1159 / 0 / 0, 97 file | 0; rollback-test.log |
| `pnpm.cmd --filter web build` | Pass | 0; rollback-build.log, còn cảnh báo chunk >500 kB, ineffective dynamic import và plugin timings |
| `git diff --check`; whitespace file mới | Pass; 12 file mới, 0 lỗi | 0 |

Các bộ nặng chạy tuần tự; Chrome chạy trước lint → typecheck → full unit → build, sau khi source đã chốt. Không chạy lại để chọn xanh; các lượt targeted thêm chỉ sau sửa/bổ sung regression, log giữ riêng (assignees-first-fix 13/13, assignees-regressions 35/35). Không có failure mới sau bản sửa R1.

[Browser 037](../apps/web/e2e/pbi037.spec.ts#L314) bổ sung bốn luồng phân công (role/account × success/failure), chạy hai viewport thành 8 case mới. Kiểm tra mảng optimistic trước, `[fresh]` sau completion, avatar đọc hiện tại, không stale error, đúng một POST. 30 diagnostics sau sửa: marker đều 0, page error/request ngoài origin/route ngoài fixture đều 0; 6 console HTTP 403 dự kiến, không console error khác. Chrome desktop 1400×900 và mobile emulation 360×740; không suy thành đa trình duyệt/thiết bị thật/BE. Vite thoát bằng `q`, exit 0; runner exit 0, cổng 4187 không còn listener. Phép liệt kê process bổ sung qua Windows CIM bị Access denied (`0x80041003`), không kết luận số process toàn máy từ phép này; log ở `rollback-process-inventory.log`. Exit của hai session do agent quản lý và kiểm cổng là bằng chứng dừng runner/server nêu trên.

Artifact ngoài Git, **chưa đính kèm PR**: [log/evidence](../apps/web/node_modules/.cache/pbi037-evidence/) có toàn bộ lượt trước/sau, `rollback-gate-exits.json` lưu exit thực tế; [kết quả browser mới](../apps/web/node_modules/.cache/pbi-037-rollback-playwright/) có 30 diagnostics và ảnh safe-content ở hai viewport. Giữ nguyên artifact browser 22 case và trace hai failure fixture cũ ở các vị trí lịch sử bên trên. [Manifest SHA-256](../apps/web/node_modules/.cache/pbi037-evidence/rollback-source-manifest.json) ghi 23 source/test/config; đối chiếu sau gate không có hash đổi, chỉ báo cáo được cập nhật sau test. `rollback-verification.json` xác nhận thân hai test tái hiện trong repo khớp nguyên bản, whitespace 12 file mới sạch và không giao file sửa 034. Manifest không gồm chính báo cáo.

Đã kiểm nhánh/status/diff với `origin/main` local ở `08a9d50`: 12 file production + 12 file mới = 24 file, chưa stage/commit. Không có file giao với danh sách sửa 034; không fetch/merge hoặc triển khai lại session/realtime/Calendar/DnD. Không đọc env/secret hoặc dữ liệu thật. Các test đều mock/fixture tổng hợp; chưa xác minh BE/Staging và không coi 403 fixture là bằng chứng BE.
### Danh sách 24 file thuộc thay đổi 037 hiện tại

| Nhóm | File |
| --- | --- |
| Production phân công | [CardMembers.tsx](../apps/web/src/features/boards/assignees/CardMembers.tsx), [assigneeData.ts](../apps/web/src/features/boards/assignees/assigneeData.ts) |
| Production attachment | [CardAttachments.tsx](../apps/web/src/features/boards/attachments/CardAttachments.tsx), [attachmentApi.ts](../apps/web/src/features/boards/attachments/attachmentApi.ts), [attachmentPermissions.ts](../apps/web/src/features/boards/attachments/attachmentPermissions.ts), [attachmentStore.ts](../apps/web/src/features/boards/attachments/attachmentStore.ts) |
| Production comment / store | [CardComments.tsx](../apps/web/src/features/boards/comments/CardComments.tsx), [useBoardStore.ts](../apps/web/src/features/boards/stores/useBoardStore.ts) |
| Production modal / menu / invite | [CardDetailsModal.tsx](../apps/web/src/features/boards/components/CardDetailsModal.tsx), [CardHeader.tsx](../apps/web/src/features/boards/components/CardHeader.tsx), [CardSidebar.tsx](../apps/web/src/features/boards/components/CardSidebar.tsx), [InviteMembersModal.tsx](../apps/web/src/features/invitations/InviteMembersModal.tsx) |
| Unit mới | [pbi037Assignees.test.tsx](../apps/web/src/features/boards/assignees/pbi037Assignees.test.tsx), [pbi037Description.test.ts](../apps/web/src/features/boards/__tests__/pbi037Description.test.ts), [pbi037Attachments.test.tsx](../apps/web/src/features/boards/attachments/pbi037Attachments.test.tsx), [pbi037Comments.test.tsx](../apps/web/src/features/boards/comments/pbi037Comments.test.tsx), [pbi037Permissions.test.tsx](../apps/web/src/features/boards/components/pbi037Permissions.test.tsx), [pbi037Invitations.test.tsx](../apps/web/src/features/invitations/pbi037Invitations.test.tsx) |
| Browser / fixture / config | [pbi037-harness.html](../apps/web/e2e/pbi037-harness.html), [pbi037-harness.tsx](../apps/web/e2e/pbi037-harness.tsx), [pbi037.spec.ts](../apps/web/e2e/pbi037.spec.ts), [playwright.pbi037.config.ts](../apps/web/playwright.pbi037.config.ts), [vite.pbi037.config.ts](../apps/web/vite.pbi037.config.ts) |
| Báo cáo duy nhất | [pbi-037-fe-security-review.md](./pbi-037-fe-security-review.md) |

Không còn finding FE mở trong phạm vi đã review và kiểm chứng. Đủ điều kiện commit/mở Draft PR để review phạm vi 037 này; chưa thực hiện các thao tác đó. Merge/nghiệm thu còn cần người review và kiểm chứng BE/Staging về quyền/membership phía server, request đang xử lý khi thu hồi quyền, upload/MIME/storage và tích hợp nền 034. Bỏ completion cũ phía FE không hoàn tác một ghi đã được server chấp nhận.
Đề xuất commit: `fix: rà soát XSS và quyền thao tác FE PBI-037`.
Đề xuất PR: `PBI-037 FE: kiểm chứng XSS và chặn thao tác khi quyền thay đổi`; mô tả nêu lỗi response/UI, giữ sanitizer, ma trận test và giới hạn BE ở trên. Chưa thực hiện các thao tác Git này.
