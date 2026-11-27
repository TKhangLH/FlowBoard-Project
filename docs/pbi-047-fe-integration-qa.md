# PBI-047 FE — tích hợp thật và QA UI

Ngày thực hiện: 27/11/2026. Đầu việc thứ Năm của Uyên: tích hợp API, sửa lỗi và QA Sprint 4–5.

**Cập nhật mới nhất sau khi duyệt async `act`:** case tải mô tả và cả suite đã pass; QA-REG-02 được sửa đúng phạm vi duyệt. Toàn FE cấu hình gốc **1043 pass / 0 fail / 0 skip, exit 0**. Lượt đúng cấu hình chẩn đoán seed 9 đạt **1041/2/0, exit 1**; case mô tả pass nhưng có hai failure khác (password recovery và activity hạn chót), đã giữ bằng chứng và không mở rộng sửa. Không tuyên bố toàn bộ chẩn đoán xanh hoặc Staging đã pass.

## Phiên bản và phạm vi

- Nhánh duy nhất: `feature/PBI-047-tim-kiem-he-thong-FE`.
- Working tree ban đầu sạch, HEAD `4eaa640`. Fetch `origin/main` và fast-forward 17 commit tới `6c7f596`.
- Phiên bản kiểm tra: `6c7f596` cộng các thay đổi chưa commit của lượt này. Không tạo nhánh/worktree, commit, push, PR, merge hoặc deploy.
- Giữ contract substring + unaccent đã chốt trong [handoff BE](./pbi-047-global-search-be-handoff.md). Không đổi BDD có câu chữ FTS, không lọc quyền/dữ liệu thay BE ở FE.
- Không đọc/nạp `.env`, không dùng dữ liệu hoặc credentials thật, không thay cấu hình dịch vụ dùng chung.

## Thay đổi

1. Hồ sơ render một `AppHeader`, có điểm truy cập search và hotkey. Test route `/profile` xác nhận chỉ một combobox search và một listener hotkey.
2. Chỉ phím `/` bị giới hạn khi focus editable. Ctrl/Cmd+K mở search từ input, textarea và contenteditable; vẫn giữ guard modal, IME, composition và keyCode 229.
3. Sửa search đứng ở “Đang chờ tìm kiếm…” sau khi focus rời rồi quay lại trong cùng một React batch: kích hoạt lại debounce nếu request cũ đã bị hủy. Focus giữa các control bên trong search vẫn giữ các trang đã tải.
4. Cập nhật metadata Hồ sơ của cùng `user.id` không còn bị coi là đổi phiên. Logout, đổi tài khoản và thay token trực tiếp vẫn làm phiên cũ hết hiệu lực. Đây là thay đổi một điều kiện trong cơ chế phiên hiện có, có test lỗi trước sửa và kiểm chứng refresh qua HTTP.
5. `ThemeToggle` có fallback khi môi trường không cung cấp `matchMedia`; khắc phục lỗi JSDOM do Hồ sơ bắt đầu mount Header.
6. Bổ sung harness browser; runner disposable truyền cờ `--browser` vào tiến trình cô lập, có timeout riêng, stream output và retry dọn file bị khóa ngắn hạn trên Windows. Giữ nguyên guard DB và kiểm tra readiness.

## Môi trường và dữ liệu

Windows, Node `24.19.0`, pnpm `12.15.0`, PostgreSQL `18.7`, Chrome `158.0.8127.37`, Vitest `3.2.7`, Playwright `1.64.1`.

- Tạo cluster PostgreSQL mới trong thư mục tạm, trust authentication chỉ cho cluster disposable trên loopback, cổng DB tự cấp. Kiểm tra directory/cluster name/port/user và marker UUID trước khi dùng.
- Tiến trình con chỉ kế thừa PATH/SystemRoot/WINDIR/TEMP/TMP. Cấu hình DB, JWT và email được tạo riêng cho fixture; không kế thừa cấu hình ứng dụng.
- Dùng helper DDL và các migration phù hợp để dựng fixture; đây **không phải** kiểm chứng toàn bộ chuỗi upgrade lịch sử. Fixture mới không có bảng preferences cũ nên không áp migration chuyển dữ liệu `0017`.
- Readiness phải thất bại trước `0015_global_search.sql`, rồi chạy được hàm chuẩn hóa sau khi áp migration này. Bộ test PostgreSQL riêng còn kiểm tra runtime role không phải superuser.
- Hai tài khoản giả `@example.invalid`; một tài khoản có Workspace + Board membership, tài khoản còn lại chỉ có Workspace membership. Có Board ngoài quyền/archived, List archived và Card archived.
- Một Board khớp và 25 Card khớp tạo tổng 26 kết quả; có Board thứ hai để kiểm tra điều hướng. Description dài hơn snippet 200 ký tự, có Markdown và dấu mốc cuối mô tả.
- FE là ứng dụng React/Vite đầy đủ, port `4179` với `strictPort`; proxy HTTP tới Fastify ở cổng loopback tự cấp. Không dùng `data=mock`, mock fetch hay Playwright route trả fixture cho luồng thật.
- Repository search/Board/Card, JWT/refresh cookie và PostgreSQL thật. Adapter kiểm tra mật khẩu là fixture giả; không tuyên bố đã kiểm chứng Argon2 ở lượt browser này.
- Attachment dùng storage file tạm và URL ký thật qua HTTP. Không chạy SMTP worker; không gửi email ra ngoài. Màn hình mời thành viên/email settings được kiểm tra hiển thị và đọc dữ liệu, không xác nhận gửi email hay delivery.

## FE → HTTP → PostgreSQL

Lượt cuối: **9 pass / 0 fail / 0 skip** trong suite browser, bao gồm bốn ca ma trận UI.

| Luồng | Bằng chứng/kết quả local |
| --- | --- |
| Board theo tên; Card theo title/description | Response HTTP thật, DTO Zod, tổng 26/2/1 theo từ khóa; không fallback mock |
| Tiếng Việt/case/đ/Đ/NFC/NFD | `thiet ke`, `THIẾT KẾ`, NFD, `ĐĂNG NHẬP`, `dang nhap` khớp đúng; PostgreSQL suite còn kiểm tra dữ liệu lưu ở NFD |
| Trim và validation | Khoảng trắng, một ký tự và 101 ký tự không phát request search; boundary Unicode/query/type/boardId được kiểm tra thêm ở unit/BE |
| Phân trang chung | Trang 1: 20 item; trang 2: 6 item; total 26, totalPages 2; 26 khóa type/id duy nhất, UI có 26 option |
| Quyền và archived | Admin/Member/Observer có cả membership đều thấy đúng total; tài khoản ngoài Board thấy rỗng. Board ngoài quyền/archived và Card trong List archived/Card archived không tăng total |
| Từ khóa đổi nhanh/hủy request | Fastify cố ý delay 800ms; browser quan sát requestfailed khi đổi q và khi logout; chỉ kết quả từ khóa mới tồn tại |
| Lỗi/retry | Hook Fastify cố ý trả 503; UI hiển thị lỗi, không có fixture fallback; bỏ lỗi và retry nhận response thật/rỗng |
| Refresh chạy đồng thời | Đăng nhập HTTP thật để có refresh cookie, thay access token fixture bằng giá trị không hợp lệ để nhận 401 thật; search + API Hồ sơ dùng đúng một refresh, giữ phiên và trả 20 item |
| Metadata Hồ sơ | Không xóa query/hủy search cùng tài khoản; test hồi quy thất bại trước sửa, pass sau sửa |
| Logout/đổi tài khoản | Xóa kết quả, hủy request đang chờ; tài khoản khác không thấy kết quả của tài khoản trước |
| Điều hướng Board/Card | Mở từ Workspace vào Board, Card với dữ liệu tải từ API; cùng Board, khác Board, đóng modal, Back/Forward và reload đạt |
| Description đầy đủ | Modal hiển thị Markdown và `KẾT THÚC MÔ TẢ ĐẦY ĐỦ` nằm sau đoạn snippet |
| Card không còn khả dụng | Archive hoặc delete sau search/reload hiển thị thông báo hợp lý; thu hồi membership hiển thị lỗi, không giữ modal dữ liệu cũ |
| Demo mock | Hai browser test hiện có desktop/mobile đều pass, giữ `data=mock`, Board/Card, Back/Forward và reload |

Delay, 503 và access token không hợp lệ là **ca lỗi có kiểm soát**, không phải bằng chứng máy chủ/DB tự lỗi. Bộ BE PostgreSQL dùng Fastify inject; chỉ bộ browser phía trên được tính là E2E qua HTTP socket.

## Ma trận UI và ảnh

Chrome headless ở `360×900` và `1440×900`; theme đổi bằng nút `ThemeToggle` thực tế, kiểm tra giá trị `fb-theme`. Bộ mock mobile riêng còn chạy `360×740`.

Lượt QA đã tạo **68 ảnh ma trận** (17 màn hình × 4 tổ hợp), cộng ảnh chẩn đoán. Để giữ PR gọn, chỉ giữ **8 ảnh đại diện và ảnh lỗi** trong Git. [Observations](./qa/pbi-047/observations.json) vẫn giữ đủ 68 mẫu đo kích thước document và lỗi quan sát; cả 68 mẫu không tràn ngang document. Table/Kanban có vùng cuộn riêng. Việc dọn ảnh không phải một lượt kiểm thử mới.

| Kích thước/theme | Kết quả luồng | Ảnh đại diện |
| --- | --- | --- |
| 360px sáng | Đi hết luồng; QA-ATTACH-01 cần workaround; toolbar Calendar cần triage | [Search](./qa/pbi-047/360-light-search.png), [Calendar](./qa/pbi-047/360-light-calendar.png) |
| 360px tối | Đi hết luồng; cùng lỗi ngoài phạm vi | [Search](./qa/pbi-047/360-dark-search.png), [Calendar](./qa/pbi-047/360-dark-calendar.png) |
| 1440px sáng | Đi hết luồng; QA-ATTACH-01 cần workaround | [Search](./qa/pbi-047/1440-light-search.png) |
| 1440px tối | Đi hết luồng; QA-ATTACH-01 cần workaround | [Search](./qa/pbi-047/1440-dark-search.png) |

Đã quan sát ảnh render thực tế: chữ/nút ở hai theme, dropdown nằm trong viewport, nhóm Board/Thẻ, scroll kết quả, modal/popover, description dài, focus khi modal mở và Ctrl+K từ form Hồ sơ. Test unit bổ sung Cmd+K, `/`, IME và focus giữa các control. Đây là viewport emulation trên Chrome, chưa thay thế QA bàn phím ảo/IME trên thiết bị mobile thật hoặc Safari/Firefox.

## Lỗi đã sửa trong phạm vi PBI-047

| ID/mức độ | Tái hiện; mong đợi/thực tế trước sửa | Kích thước/theme | Trạng thái |
| --- | --- | --- | --- |
| SEARCH-01 / P2 | Vào `/profile`; mong có search/hotkey, thực tế không mount Header | Cả bốn | Đã sửa, route test + browser |
| SEARCH-02 / P2 | Focus input khác rồi Ctrl/Cmd+K; mong mở search, thực tế editable guard return sớm | Cả bốn | Đã sửa; modal/IME vẫn không bị giành focus |
| SEARCH-03 / P2 | Search, mở/đóng Card, focus quay lại cùng batch; mong search tiếp tục, thực tế request bị hủy và đứng ở trạng thái chờ | Tái hiện desktop; hồi quy áp dụng cả bốn | Đã sửa; test mới red trước sửa, green sau sửa; điều hướng HTTP đạt |
| SEARCH-04 / P2 | Search đang chạy trên Hồ sơ, GET profile cập nhật user cùng id; mong giữ phiên/query, thực tế object user mới làm đổi revision và hủy request | Tái hiện desktop; cơ chế chung | Đã sửa điều kiện identity; unit red/green và concurrent refresh HTTP đạt |

## Lỗi/quan sát ngoài phạm vi để nhóm phân loại

### QA-ATTACH-01 — P2, còn mở

- Bước: mở Card có quyền Admin → bấm `Đính kèm` ở sidebar.
- Mong đợi: mở hộp chọn file theo hành vi đã có trong test attachment hiện hữu.
- Thực tế: chỉ mở section, không phát filechooser. Tái hiện ở cả bốn tổ hợp, được ghi trong observations.
- Workaround đã dùng trong QA: `Thêm → Chọn tệp`; upload PNG và đặt cover qua HTTP thật sau đó đạt.
- Bằng chứng: [360 sáng](./qa/pbi-047/360-light-attachment-sidebar.png), [1440 tối](./qa/pbi-047/1440-dark-attachment-sidebar.png).
- Không sửa component attachment trong PBI này. `chooseButtonRef` chỉ có khi picker mở là điểm cần nhóm attachment kiểm tra.

### QA-CAL-01 — P3, cần triage bố cục

- Bước: Board → Lịch ở 360px, theme sáng hoặc tối.
- Mong đợi: tiêu đề tháng/năm dễ đọc và toolbar có khoảng trống phù hợp.
- Thực tế: tiêu đề tháng/năm xuống nhiều dòng giữa hai cụm nút; toolbar chật. Không tràn ngang document, chưa kết luận là lỗi chức năng.
- Bằng chứng: [360 sáng](./qa/pbi-047/360-light-calendar.png), [360 tối](./qa/pbi-047/360-dark-calendar.png).
- Giữ nguyên trong feature freeze, chuyển nhóm Calendar phân loại.

### QA-REG-01 — lịch sử regression cần điều tra

- Lượt toàn FE cuối với 2 worker: **1040 pass / 3 fail / 0 skip**, tổng 1043 test.
- Fail: Checklist scenario tạo mới không tìm thấy nút `Checklist`; bình luận scenario gửi mới không tìm thấy dialog; Table preferences ca bắt buộc cột title nhận payload khác mong đợi.
- Hai lỗi đầu cũng xuất hiện trong lượt toàn FE mặc định trước đó (**1038 pass / 2 fail**, trước khi thêm ba hồi quy mới).
- Nhóm ba file chạy riêng trên source baseline `6c7f596`: **52 pass / 0 fail / 0 skip**; trên source hiện tại: **51 pass / 1 fail / 0 skip**, còn Checklist scenario 1. Lượt chạy riêng hai file Checklist/comments trước đó có **32/32 pass** ở cả baseline và source lúc đó. [Validation results](./qa/pbi-047/validation-results.json) giữ các số liệu này theo lượt hiện có.
- Ở lượt trước chưa đủ bằng chứng gán ba failure cho thay đổi search hoặc kết luận test cũ sai. Các kết quả lỗi này được giữ nguyên; xem điều tra tiếp bên dưới. Không sửa test/BDD, không tăng timeout để che failure và không coi chạy riêng pass là toàn regression pass.

## Lịch sử điều tra trước khi duyệt sửa test — 27/11/2026

Giữ nhánh và HEAD `6c7f596`, giữ toàn bộ thay đổi chưa commit của lượt tích hợp. Lượt điều tra này **chưa sửa thêm production hoặc test cũ**. [Kết quả điều tra tổng hợp](./qa/pbi-047/validation-results.json) giữ số liệu từng lượt và danh sách failure; file trace/checksum chi tiết của lượt cũ đã được dọn khỏi bộ tài liệu commit.

### Phương pháp và kiểm soát so sánh

- Đọc test, kết quả JSON cũ, `KanbanCard`, modal, Table preferences/store, search, auth/session, Header Hồ sơ và ThemeToggle.
- Tái hiện nhóm ba suite trên working tree với cấu hình gốc và `--maxWorkers=2`: **52 pass / 0 fail / 0 skip, exit 0**. Đây là một lượt điều tra, không thay thế regression toàn FE.
- Tạo bản sao chỉ từ source FE/config được allowlist: baseline lấy bằng `git show 6c7f596:<path>`, current lấy byte hiện tại; thêm test route Hồ sơ vào bản sao current. Không dùng Git worktree, swap file source, reset, stash hay đọc/copy file môi trường.
- Hai lần dựng bản sao đầu thiếu JSX transform (thiếu config, rồi source nằm dưới `node_modules`): mỗi variant báo **1 pass / 51 fail / 0 skip**, `React is not defined`. Đã loại khỏi bằng chứng sản phẩm, chuyển bản sao sang vùng `.cache` với cấu hình TypeScript đầy đủ.
- Bản sao hợp lệ chạy nhóm ba suite: baseline **52/0/0**, current **52/0/0**. Cặp chạy có trace cũng **52/0/0** mỗi bên. Chạy tuần tự, cùng dependency/config và 2 worker; không chạy browser đồng thời trong cặp so sánh toàn FE.
- Instrumentation chỉ ghi thời điểm timer/click/`showModal` và path/body PUT fixture; không đổi assertion, timeout, timer 350ms, số worker hay response. Checksum xác nhận năm file production PBI-047 và ba test cũ vẫn khớp bản chụp đầu lượt.
- Toàn FE có trace, 2 worker: baseline **1035/0/0**, current **1043/0/0**, cả hai exit 0. Chênh 8 test do các hồi quy search đã thêm trong lượt tích hợp. Kết quả này không được dùng để thay thế cấu hình worker mặc định đang lỗi.
- Toàn FE có trace, worker mặc định (không truyền giới hạn; máy có 12 logical processor): baseline **1033/2/0**, current **1040/3/0**, cả hai exit 1. Baseline lỗi Checklist scenario 1 và Table; current lỗi Comments scenario 1, Checklist scenario 1 và scenario 6. Mỗi cấu hình/cặp được chạy một lượt định trước; không chạy đến khi gặp xanh rồi dừng.
- Lượt regression lỗi lịch sử bắt đầu `2026-11-26T22:19:47.247Z`; browser log ghi bắt đầu `05:19:53` giờ địa phương cùng ngày kiểm thử, tức hai lượt chạy chồng nhau. Đây là yếu tố tải máy có thể làm timing xấu hơn, không phải bằng chứng duy nhất để kết luận nguyên nhân.

### Nguyên nhân từng failure

| Failure | Bằng chứng | Phân loại / trạng thái |
| --- | --- | --- |
| PBI-015 Checklist scenario 1 | Click title đi qua timer 350ms trong `KanbanCard`; test dùng `findByRole` với hạn mặc định 1000ms. Trace current: timer fire ở +854ms, `showModal` ở +2305ms; baseline cũng fail, modal ở +1507ms. Lỗi xảy ra trước thao tác tạo Checklist, modal vẫn mở. | Test phụ thuộc timer thực + lịch render JSDOM khi chạy đồng thời. Có bằng chứng tồn tại ở baseline, chưa thấy lỗi production PBI-047. Chưa sửa test; scenario 6 cùng đường mở Card cũng timeout trong lượt current có trace. |
| PBI-018 Comments scenario 1 | Current: timer fire +365ms, `showModal` +1182ms và `findByRole('dialog')` timeout. Baseline lượt mặc định pass nhưng modal +1073ms, thể hiện race với timeout/event loop; cặp 2 worker đều pass. Failure xảy ra trước gửi bình luận, không phải lỗi API bình luận. | Đã xác định failure hiện tại tại ranh giới chờ modal; chưa tái hiện failure Comments trên baseline lượt này, nên không gán toàn bộ lịch sử Comments là “lỗi cũ”. Cần test điều khiển timer thay vì thời gian thực; chưa sửa test. |
| PBI-021 required title / PUT payload | Assertion chọn `fetcher.mock.calls.find(([, init]) => init.method === 'PUT')`. Store cũng gửi PUT debounce 400ms tới `/view-configs/table`, payload `{settings,isLastActive}`. Trace baseline lỗi ghi PUT của **board-b** từ case trước vào +0ms; PUT đúng `/board-a/table-view/preferences` ở +253ms có đủ ba hiddenColumns. Ca chẩn đoán kiểm soát clock tái hiện hai PUT theo thứ tự gây sai assertion ở cả baseline/current, **2/0/0, exit 0**. | Lỗi test isolation và chọn request không giới hạn endpoint; không có bằng chứng payload preferences production sai. Cần scope assertion + dọn debounce/store giữa case, chờ duyệt. |

Các test Checklist/Comments render `LiveBoard`, không render `ProfilePage` hoặc `AppHeader`/`GlobalSearch`. Các effect hotkey có cleanup; hai case đầu không dùng fake timer và không cập nhật metadata tài khoản trong luồng click. `ThemeToggle` chỉ đồng bộ class/theme localStorage; không nằm trong cây render của hai case này. Thay đổi so sánh `user.id` không phải một auth mutation đang chạy ở failure đã ghi. Không thay đổi auth rộng hơn để chữa lỗi test timing.

### Đề xuất ở lượt trước — trạng thái thực hiện ghi ở lượt sau

[AGENTS.md](../AGENTS.md) quy định: **“KHÔNG sửa test để cho pass \"xanh giả\"; nếu test sai, giải thích lý do và chờ người duyệt.”**

Đây là đề xuất và trạng thái tại thời điểm điều tra trước khi người dùng duyệt. Kết quả sau duyệt được ghi riêng bên dưới; không xóa các failure cũ.

1. Checklist/Comments: giữ click title và toàn bộ assertion CRUD/permission; điều khiển đúng timer 350ms trong `act` bằng fake timer rồi trả timer thật trước các bước chờ API/DOM. Luôn restore timer trong cleanup. Không tăng timeout hoặc bỏ kiểm tra dialog/Checklist. Bổ sung/chạy các case mở title, double-click và unmount để tránh che lỗi hủy timer. Đây là đề xuất, chưa kiểm thử bản sửa test.
2. Table: chọn PUT theo **đúng path `/api/boards/board-a/table-view/preferences` và method**, rồi assert payload/call count; trong setup/cleanup gọi `clearDebounceTimers()` và reset `useViewPreferenceStore.preferences` để case trước không gửi sang fetch spy mới. Vẫn kiểm tra title bắt buộc và ba cột tùy chọn. Không chặn PUT production bằng workaround.

Chưa đề nghị merge chỉ dựa trên lượt 2 worker xanh. Cần duyệt sửa test, chạy lại các suite và toàn FE với cấu hình gốc, rồi xem kết quả thực tế. QA-ATTACH-01, QA-CAL-01 vẫn mở riêng; Staging chưa kiểm chứng.

### Regression bàn giao với cấu hình gốc

```powershell
pnpm.cmd --filter web exec vitest run --reporter=json --outputFile=node_modules/.cache/pbi047-regression-investigated.json
```

Không truyền `maxWorkers`, không dùng config chẩn đoán và không chạy browser đồng thời. Kết quả **1040 pass / 3 fail / 0 skip, exit 1**, 90 file:

1. Checklist scenario 1: không tìm thấy nút Checklist, tại [test dòng 148](../apps/web/src/features/boards/checklists/CardChecklists.test.tsx#L148).
2. Checklist “Khóa các thao tác ghi trong cùng checklist…”: không tìm thấy dialog, tại [test dòng 520](../apps/web/src/features/boards/checklists/CardChecklists.test.tsx#L520).
3. Comments “Kiểm tra rỗng bằng Zod, khóa nút khi đang gửi/sửa…”: không tìm thấy dialog, tại [test dòng 526](../apps/web/src/features/boards/comments/CardComments.test.tsx#L526).

Hai case mới trong lượt này cũng click title rồi chờ dialog trước khi bắt đầu kiểm tra nghiệp vụ, nhưng chưa có trace timing riêng cho từng case: giữ mở, không tự gán toàn bộ cho nguyên nhân của scenario 1. Comments scenario 1 và Table pass trong lượt này **không** xóa failure lịch sử hoặc bằng chứng đã tái hiện. **Toàn FE vẫn chưa xanh; chưa đủ điều kiện đề nghị merge.**

Kiểm tra bổ sung cuối lượt: `pnpm.cmd --filter web typecheck` **exit 0**; `pnpm.cmd --filter web lint` **exit 0, 7 cảnh báo như trước**; nhóm search/auth/session/App/Card **119 pass / 0 fail / 0 skip, exit 0**. Không chạy lại BE 5 unit/17 PostgreSQL hoặc mock browser 2 case vì lượt điều tra không sửa production, điều hướng hay runner; các số này trong phần trước vẫn là lịch sử, không phải lượt chạy mới.

Lệnh nhóm liên quan dùng đúng cấu hình gốc:

```powershell
pnpm.cmd --filter web exec vitest run src/features/search src/api.test.ts src/features/auth/stores/useAuthStore.test.ts src/features/boards/components/CardDetailsModal.test.tsx src/features/boards/components/CardDescription.test.tsx --reporter=json --outputFile=node_modules/.cache/pbi047-focused-investigated.json
pnpm.cmd --filter web exec vitest run src/features/boards/checklists/CardChecklists.test.tsx src/features/boards/comments/CardComments.test.tsx src/features/boards/table/tablePreferences.test.tsx --maxWorkers=2 --reporter=json --outputFile=node_modules/.cache/pbi047-investigation-group-1.json
```

Các helper chẩn đoán local đã chạy (scratch trong cache, không phải CLI production): `node apps/web/node_modules/.cache/pbi047-investigate.cjs` dựng bản sao và chạy nhóm; `pbi047-diagnose.cjs` thêm logging; `pbi047-full-compare.cjs` chạy cặp toàn FE 2 worker; `pbi047-default-trace.cjs` và cùng lệnh với `--baseline` chạy cặp mặc định; `pbi047-table-repro.cjs` kiểm soát thứ tự hai PUT. Tất cả spawn Node/Vitest với `envDir:false`; các cặp toàn FE chỉ nhận NODE_ENV=test và allowlist PATH/SystemRoot/WINDIR/TEMP/TMP. Kết quả chi tiết/config/exit được trích vào evidence JSON trước khi dọn bản sao source và fixture chẩn đoán. Không sửa file test gốc để chạy các helper này.

### Browser chạy trực tiếp và teardown

Chạy từ root, **không redirect stderr**:

```powershell
pnpm.cmd --filter @flowboard/api test:pbi047:local --browser
```

Lượt bắt đầu `05:45:58` giờ địa phương: **9 pass / 0 fail / 0 skip**, đúng `tests/search.browser.test.mts`, Vitest 159.44s; **command exit 0**. Không chạy nhầm 17 BE test. Luồng chính vẫn dùng FE → HTTP socket → Fastify → PostgreSQL disposable, không `data=mock`, không mock fetch/search response. Các ca delay/503 vẫn được đánh dấu kiểm thử lỗi có kiểm soát.

Teardown đã await đóng browser, Vite, Fastify và pool; runner xác nhận PostgreSQL dừng và xóa scope. Kiểm tra trước/sau: **0 thư mục `flowboard-pbi047-*`, 0 listener 4179**; các process Node/PostgreSQL đã ghi nhận của lượt chạy không còn. Không dừng hoặc xóa dịch vụ bên ngoài. Lệnh bắt buộc chạy đủ 9 case nên tự chụp lại 68 ảnh hiện có; không chạy thêm một vòng ma trận riêng. Không tuyên bố sửa attachment/Calendar từ kết quả pass này.

Sau khi trích bằng chứng, đã kiểm tra đường dẫn nằm trong workspace và dọn **3 thư mục bản sao source/fixture chẩn đoán do lượt này tạo**. Kiểm tra cuối: 0 bản sao còn lại, 0 scope PostgreSQL disposable, 0 listener 4179; cả 8 checksum source/test trong evidence vẫn khớp working tree. Nhánh vẫn là `feature/PBI-047-tim-kiem-he-thong-FE`, HEAD `6c7f596`; không commit/push/merge/deploy. `git diff --check` exit 0.

## Sửa test trong phạm vi được duyệt

Người dùng duyệt điều khiển timer Checklist 350ms; giới hạn đúng PUT preferences và dọn debounce/store/mock ở Table; Comments/các case chờ dialog phải có trace riêng trước sửa. Nguyên nhân khác cần xin duyệt bổ sung. Nhánh vẫn `feature/PBI-047-tim-kiem-he-thong-FE`, HEAD `6c7f596`; giữ thay đổi tích hợp chưa commit. **Lượt này không sửa production, cấu hình Vitest, timeout, số worker hoặc số test.**

### Trace trước sửa và quyết định theo từng case

Ghi trace chẩn đoán cho từng case trong Checklist/Comments: click, đặt/chạy/hủy timer, bắt đầu/kết thúc/reject `findByRole`, mở/đóng modal và thay revision phiên. Plugin chỉ thêm logging khi chạy; không sửa response, assertion, timeout hay worker. Các thời điểm dưới đây tính từ click title.

| Case | Trace thực tế | Quyết định |
| --- | --- | --- |
| Comments scenario 1 | Chờ từ +70ms, timer chạy +506ms, query reject +1366ms, modal mở +1379ms; không có đổi phiên xen giữa | Cùng nguyên nhân timer thực/render vượt budget đã được duyệt; áp helper điều khiển 350ms |
| Comments validation/retry | Lượt mặc định pass: modal +602ms, query resolve +657ms. Lượt thứ tự seed 9: chờ +71ms, timer chạy +526ms, reject +1382ms, modal mở +1393ms; không có đổi phiên xen giữa | Có failure trace riêng trước sửa; áp helper cho bước click title, giữ toàn bộ validation/khóa gửi/retry assertion |
| Checklist scenario 1 | Chờ +13ms, timer chạy +701ms, reject +1565ms, modal mở +1575ms | Áp helper trong phạm vi Checklist đã duyệt |
| Checklist giữ bản nháp/retry | Seed 9: chờ +13ms, timer chạy +579ms, reject +1935ms, modal mở +1943ms | Cùng timer mở title, sửa bước mở trước assertion nghiệp vụ |
| Checklist khóa thao tác cùng checklist | Lượt trace mặc định resolve dialog +786ms; seed 9 resolve +863ms, timer chạy lần lượt +400/+391ms, không có đổi phiên xen giữa | Hai lượt mới không tái hiện failure lịch sử ở case này. Chỉ áp dụng phần Checklist được duyệt: điều khiển timer chung trước các assertion, không gán failure lịch sử là lỗi cũ đã chứng minh |

Seed **9** được tính trước từ thuật toán shuffle của Vitest và thứ tự khai báo để chạy Comments validation/retry đầu file; không dò seed theo kết quả xanh/đỏ. Có đúng một lượt trước sửa và một lượt sau sửa ở thứ tự này để xác minh giả thuyết cold render/thứ tự. Đây là cấu hình chẩn đoán, không thay cấu hình gốc bàn giao.

### Thay đổi đã thực hiện

- Thêm [helper mở từ title](../apps/web/src/features/boards/test-utils/openCardFromTitle.ts): vẫn `fireEvent.click(screen.getByText(title))`; chỉ fake `setTimeout`/`clearTimeout`, advance **đúng 350ms** trong async `act`, luôn trả timer thật trong `finally`. Hoàn tất React trước khi bắt đầu các chờ DOM/API hiện hữu. Không gọi thẳng `openCard`, không click vùng khác để né timer.
- [Checklist](../apps/web/src/features/boards/checklists/CardChecklists.test.tsx): 9 vị trí click title dùng helper. [Comments](../apps/web/src/features/boards/comments/CardComments.test.tsx): 8 vị trí dùng helper sau khi có trace theo case; các test render modal trực tiếp giữ nguyên.
- [Table preferences](../apps/web/src/features/boards/table/tablePreferences.test.tsx): `preferencePuts` lọc đúng path chứa Board ID đã encode và method PUT; giữ payload/call count assertion. Setup/cleanup dọn debounce, store preferences, persisted preferences và mock. Không mock chặn hàm lưu cấu hình production.
- Audit AST, chuẩn hóa LF/CRLF để so sánh: Checklist giữ **84** `expect`, Comments **88**, Table **64**; tên matcher và mọi đối số expected giữ nguyên. Đối số `expect` của Checklist/Comments giữ nguyên; Table chỉ đổi cách chọn đúng request. Không bỏ assertion, skip hoặc thêm test để bù số pass.
- Checksum năm file production PBI-047 vẫn khớp trước lượt sửa test. Diff chỉ thêm/sửa test/helper cùng tài liệu/bằng chứng QA.

### Lệnh và kết quả sau duyệt

| Lượt / điều kiện | Pass / fail / skip | Exit |
| --- | --- | --- |
| Trước sửa, toàn FE + logging, worker mặc định | **1040 / 3 / 0** | 1 |
| Trước sửa, toàn FE + logging, shuffle tests seed 9 | **1039 / 4 / 0** | 1 |
| Ba suite đã sửa, cấu hình gốc, worker mặc định | **52 / 0 / 0** | 0 |
| Toàn FE, cấu hình gốc, worker mặc định, không instrumentation/shuffle override | **1043 / 0 / 0**, 90 file | **0** |
| Sau sửa, toàn FE + logging hydration, shuffle tests seed 9 | **1042 / 1 / 0** | 1 |
| FE typecheck | — | 0 |
| FE lint | 7 cảnh báo đã có, không lỗi | 0 |

Các command bàn giao chạy từ root:

```powershell
pnpm.cmd --filter web exec vitest run src/features/boards/checklists/CardChecklists.test.tsx src/features/boards/comments/CardComments.test.tsx src/features/boards/table/tablePreferences.test.tsx --reporter=json --outputFile=node_modules/.cache/pbi047-approved-related.json
pnpm.cmd --filter web typecheck
pnpm.cmd --filter web lint
pnpm.cmd --filter web exec vitest run --reporter=json --outputFile=node_modules/.cache/pbi047-approved-regression.json
```

Chẩn đoán local: helper scratch `node apps/web/node_modules/.cache/pbi047-approved-trace.cjs`; tiếp theo `--shuffle` (seed 9) trước sửa; `--shuffle --board` sau sửa để thêm trace Board API. Config chẩn đoán merge cấu hình Vitest gốc, thêm setup/plugin logging và chỉ override shuffle ở hai lượt được ghi rõ. Không có lượt nào giảm worker hoặc tăng timeout. [Validation JSON](./qa/pbi-047/validation-results.json) giữ lịch sử kết quả, exit, danh sách failure và tóm tắt audit assertion; file trace/checksum chi tiết đã được dọn.

Không chạy lại browser/BE/68 ảnh trong lượt sửa test này vì runtime/UI/runner không thay đổi. Kết quả HTTP/PostgreSQL browser **9/0/0 exit 0**, BE 5 unit/17 PostgreSQL và mock browser 2 case ở các mục trước là bằng chứng lịch sử, không phải lượt chạy mới. QA-ATTACH-01 và QA-CAL-01 vẫn giữ riêng; Staging chưa kiểm chứng.

### QA-REG-02 — lịch sử trước khi duyệt async act

Các bằng chứng/đề xuất sau đây được ghi trước lượt duyệt bổ sung. Trạng thái sau khi thực hiện nằm ở phần tiếp theo.

- Mức độ: P2 về độ ổn định kiểm thử; môi trường JSDOM (`innerWidth=360`), chưa xác định lỗi UI browser.
- Case: `CardDetailsModal responsive layout > opens a search result with the full saved description from the Board API`, trong [test modal](../apps/web/src/features/boards/components/CardDetailsModal.test.tsx#L106).
- Tái hiện: toàn FE chẩn đoán, worker mặc định, `sequence.shuffle.tests=true`, `sequence.seed=9`; fail trước và sau các sửa test đã duyệt. Pass trong lượt toàn FE cấu hình gốc. Không suy luận pass riêng là case đã ổn định.
- Mong đợi: fixture Board API và React dựng modal xong, sau đó giữ kiểm tra đầy đủ Markdown/mô tả đã lưu. Thực tế: DOM query timeout trước khi effect mở modal chạy; không phải thiếu `includeDescription`.
- Trace riêng tính từ bắt đầu chờ dialog: metadata +270ms, HTTP cards **200** với `includeDescription=true` +329ms, danh sách đã tải +529ms, query reject +2422ms, modal `showModal` +2438ms. Không có timer click title 350ms. Không có đổi phiên xen giữa tải dữ liệu và query reject.
- Nguyên nhân được quan sát: chuỗi hydrate Board API/React commit chưa được đồng bộ trước DOM polling trong JSDOM tải cao. Chưa thấy lỗi production trả/mất description; không sửa production để làm test xanh. Failure này được phát hiện bằng thứ tự chẩn đoán, không được ghi là regression cấu hình gốc fail.
- **Đề xuất cần duyệt:** bọc thao tác navigate/render hiện hữu và việc hoàn tất fixture Board API trả ngay trong async `act`, rồi mới gọi `findByRole`; giữ fixture chỉ trả description khi query có `includeDescription=true`, giữ mọi assertion nội dung/Markdown/điều hướng. Không tăng timeout, không thêm timer giả vào route API. Chưa thực hiện/kiểm thử bản sửa này.
- Đây là nguyên nhân khác phần timer 350ms đã duyệt. Theo quy tắc người dùng và [AGENTS.md](../AGENTS.md), dừng sửa case này để xin duyệt bổ sung sau khi đã hoàn thành phần độc lập.

**Kết luận lượt trước:** regression cấu hình gốc đã xanh **1043/0/0 exit 0**. Khi đó chưa đề nghị merge vô điều kiện vì QA-REG-02 còn lỗi ở thứ tự chẩn đoán và cần duyệt riêng; không gộp nó vào các case timer đã sửa.

Đã trích trace trước khi dọn scope chẩn đoán do lượt này tạo; kiểm tra đường dẫn nằm trong workspace trước khi xóa. Kiểm tra cuối: **0 scope chẩn đoán còn lại, 0 PostgreSQL disposable, 0 listener 4179**. Checksum bốn file test/helper khớp bằng chứng; `git diff --check` exit 0. Không commit, push hoặc deploy.

## Đồng bộ Board API/React bằng async act — đã được duyệt

Người dùng duyệt sửa đúng case tải đầy đủ mô tả: giữ thao tác, assertion, timeout; không sleep, bỏ qua luồng tải, ép modal mở, sửa production hoặc test khác. Giữ nhánh `feature/PBI-047-tim-kiem-he-thong-FE`, HEAD `6c7f596` và toàn bộ thay đổi chưa commit.

### Thay đổi và bằng chứng

Chỉ [CardDetailsModal.test.tsx](../apps/web/src/features/boards/components/CardDetailsModal.test.tsx#L135) thêm import `act` và bọc hai thao tác `navigateSearchItem`/`render(InvitationDestination)` hiện hữu trong `await act(async () => { … })`. Các fixture Board metadata, membership, HTTP Card và điều kiện `includeDescription=true` giữ nguyên. Không gọi thẳng store load hoặc API để né luồng component; không gọi `showModal` từ test; không đổi `findByRole`/assertion/timeout.

Audit byte/source (chuẩn hóa LF/CRLF khi so diff) kiểm tra **328 file source**: chỉ file test đã duyệt đổi đúng import/wrapper; **327 file khác giữ nguyên**. Fixture và mọi assertion giữ nguyên. [Kết quả tổng hợp](./qa/pbi-047/validation-results.json) giữ kết quả từng lượt và failure messages/stack của hai case seed 9 còn mở; file audit/trace chi tiết đã được dọn.

Trace trong lượt seed 9 sau sửa, tính từ bắt đầu `findByRole('dialog')`:

- Board metadata hoàn tất **-283ms**; HTTP Card **200**, có `includeDescription=true`, **-239ms**.
- Danh sách Card sẵn sàng **-220ms**; `showModal` **-95ms**.
- Query resolve **+24ms**; assertion Markdown và phần cuối mô tả đầy đủ pass.

React/fixture đã hoàn tất trước khi bắt đầu hạn chờ DOM. Không thay response hoặc loại bỏ đoạn tải đã gây race trước đây.

### Các lượt chạy thực tế

| Lượt | Pass / fail / skip | Exit |
| --- | --- | --- |
| Chạy riêng case bằng `-t` | **1 / 0 / 4** | 0 |
| Cả suite CardDetailsModal, cấu hình gốc | **5 / 0 / 0** | 0 |
| Đúng cấu hình chẩn đoán trước đây, worker mặc định, shuffle tests seed 9, cùng setup/plugin trace | **1041 / 2 / 0** | **1** |
| Toàn FE cấu hình gốc, worker mặc định, không instrumentation/shuffle override | **1043 / 0 / 0**, 90 file | **0** |
| FE typecheck / lint bổ sung | Lint còn 7 cảnh báo đã có | 0 / 0 |

Bốn skip trong lượt riêng là **bốn case không được chọn bởi bộ lọc `-t` do yêu cầu chạy riêng**, không thêm `.skip` và không tính là đã chạy. Cả suite và hai lượt toàn FE không có skip. Case tải mô tả có trạng thái **passed trong cả bốn lượt**. Không chạy lại đến khi xanh: mỗi lệnh yêu cầu chạy một lượt sau sửa.

```powershell
pnpm.cmd --filter web exec vitest run src/features/boards/components/CardDetailsModal.test.tsx -t 'opens a search result with the full saved description from the Board API' --reporter=json --outputFile=node_modules/.cache/pbi047-board-act-case.json
pnpm.cmd --filter web exec vitest run src/features/boards/components/CardDetailsModal.test.tsx --reporter=json --outputFile=node_modules/.cache/pbi047-board-act-suite.json
node apps/web/node_modules/.cache/pbi047-board-act-trace.cjs --shuffle --board
pnpm.cmd --filter web exec vitest run --reporter=json --outputFile=node_modules/.cache/pbi047-board-act-regression.json
pnpm.cmd --filter web typecheck
pnpm.cmd --filter web lint
```

Helper chẩn đoán là bản sao helper lượt lỗi trước, **chỉ đổi tên file output để giữ lịch sử**; vẫn merge cấu hình Vitest gốc, dùng cùng setup/plugin, allowlist môi trường con, worker mặc định, `sequence.shuffle.tests=true`, `sequence.seed=9`. Không đổi timeout hoặc seed. Cấu hình gốc chạy riêng sau khi lượt chẩn đoán kết thúc, không có browser hoặc bộ test khác chạy đồng thời.

### Hai failure mới của lượt seed 9 — giữ nguyên, chưa phân loại nguyên nhân

| ID / case | Thực tế / mong đợi | Trạng thái |
| --- | --- | --- |
| QA-REG-03 — PasswordRecoveryPage: redirect login với success feedback | [Dòng 180](../apps/web/src/features/auth/components/PasswordRecoveryPage.test.tsx#L180): `document.activeElement` là body, mong là phần tử status | Chỉ quan sát fail ở lượt seed 9 này; chưa điều tra nguyên nhân. Không sửa test/production |
| QA-REG-04 — CardTitleEditor: cập nhật activity sau due-date PATCH | [Dòng 155](../apps/web/src/features/boards/activity/CardTitleEditor.test.tsx#L155): không tìm thấy dòng activity thông báo hạn chót 31/12/2026 | Chưa điều tra nguyên nhân. Không sửa test/production |

Failure messages và stack của hai case còn mở được chuyển vào trường `remainingSeed9Failures` của [validation JSON](./qa/pbi-047/validation-results.json) trước khi dọn file chẩn đoán riêng. Hai failure mới chưa có trace chẩn đoán riêng theo case, nên **không kết luận là lỗi cũ, flaky hoặc lỗi production**. Làm đúng giới hạn người dùng: không mở rộng sửa hoặc chạy lại hai test để lấy kết quả xanh.

**Kết luận mới nhất:** QA-REG-02 đã được kiểm chứng sau sửa; regression cấu hình gốc xanh **1043/0/0 exit 0**. Toàn bộ cấu hình seed 9 **chưa xanh** (**1041/2/0 exit 1**), cần điều tra riêng QA-REG-03/04 trước khi tuyên bố mọi kiểm tra đều đạt. Không chạy lại browser/BE/ma trận ảnh vì production và UI không đổi. QA-ATTACH-01, QA-CAL-01 giữ riêng; Staging chưa kiểm chứng. Chưa commit/push/deploy.

Đã lưu trace/failure trước khi dọn scope chẩn đoán tạm; log/JSON gốc trong cache và bằng chứng QA được giữ nguyên. Kiểm tra cuối: 0 scope chẩn đoán tạm, 0 thư mục PostgreSQL disposable, 0 listener 4179. Nhánh/HEAD không đổi; `git diff --check` exit 0.

## Lệnh và kết quả thực tế của các lượt trước

Trên Windows dùng `pnpm.cmd` vì PowerShell chặn launcher `pnpm.ps1`. Các JSON kết quả gọn được lưu ở [validation results](./qa/pbi-047/validation-results.json).

| Lệnh/nhóm | Pass / fail / skip hoặc exit |
| --- | --- |
| `pnpm.cmd --filter web typecheck` | Exit 0 |
| `pnpm.cmd --filter web lint` | Exit 0, 7 cảnh báo cũ: Modal, DueDateBadge, ProfilePage, CardChecklists, TableFilters (2), WorkspacePage |
| `pnpm.cmd --filter @flowboard/api exec tsc --noEmit` | Exit 0 |
| `pnpm.cmd exec oxlint apps/api/scripts/lib/disposable-postgres.ts apps/api/scripts/test-pbi047-local.ts apps/api/tests/search.browser.test.mts apps/web/integration/pbi047.browser.mts` | Exit 0 |
| `pnpm.cmd --filter web exec vitest run src/features/search src/api.test.ts src/features/auth/stores/useAuthStore.test.ts src/features/boards/components/CardDetailsModal.test.tsx src/features/boards/components/CardDescription.test.tsx` | **119 / 0 / 0**, 11 file |
| `pnpm.cmd --filter @flowboard/api exec vitest run tests/search.test.ts` | **5 / 0 / 0** |
| `pnpm.cmd --filter @flowboard/api test:pbi047:local` | **17 / 0 / 0**, disposable PostgreSQL, exit 0 |
| `pnpm.cmd --filter @flowboard/api test:pbi047:local --browser` | Lượt trực tiếp bổ sung: **9 / 0 / 0**, **exit 0**; cleanup cluster/thư mục xác nhận thành công |
| `pnpm.cmd --filter web exec playwright test --config playwright.search.config.ts` | **2 / 0 / 0**, mock desktop/mobile |
| `pnpm.cmd --filter web test` | Lượt sau sửa ThemeToggle: **1038 / 2 / 0**; lượt đầu **1026 / 14 / 0**, gồm 9 lỗi matchMedia đã sửa |
| `pnpm.cmd --filter web exec vitest run --maxWorkers=2 --reporter=json --outputFile=node_modules/.cache/pbi047-regression-final.json` | **1040 / 3 / 0**, exit 1; xem QA-REG-01 |
| Chạy riêng ba file Checklist/comments/Table preferences với `--maxWorkers=2` | Baseline **52 / 0 / 0**; source hiện tại **51 / 1 / 0**, không coi là regression xanh |
| Cặp bản sao toàn FE có trace, `--maxWorkers=2` | Baseline **1035 / 0 / 0**, current **1043 / 0 / 0**, exit 0 mỗi bên; chỉ là cặp chẩn đoán |
| Cặp toàn FE có trace, worker mặc định | Baseline **1033 / 2 / 0**, current **1040 / 3 / 0**, exit 1 mỗi bên |
| Toàn FE cấu hình gốc sau điều tra, không instrumentation | **1040 / 3 / 0**, exit 1; danh sách lỗi bàn giao ở trên |
| `git diff --check` | Exit 0 |

Các bước dựng harness từng thất bại được phân biệt với lỗi sản phẩm: cờ browser ban đầu bị mất làm chạy lại 17 BE test (không tính E2E); fixture 0017 gây suite fail với 9 skip; adapter mật khẩu fixture sai gây 9 fail; thiếu repository assignable-members và selector modal gây các lượt 4/5 hoặc 6/3. Các lỗi này đã sửa trong harness. Không dùng các lượt skip/fixture failure làm bằng chứng pass.

Lượt browser trước được redirect qua PowerShell `2>&1`: shell báo exit 1 với `NativeCommandError`; log bên trong có **9 passed** và xác nhận cleanup thành công. Lượt trực tiếp bổ sung đã xác nhận **exit 0**, nên giới hạn exit code này đã được xử lý bằng bằng chứng mới, không chỉ suy luận từ số test pass. Lỗi lint path chứa `..` trong một lệnh phụ đã được sửa bằng cách chạy oxlint từ root như bảng trên.

## Dọn tài nguyên và giới hạn môi trường

- Sandbox chặn PostgreSQL ở `pg_ctl` (restricted token error 87); đã chạy runner ngoài sandbox theo approval của công cụ, chỉ trên cluster disposable.
- Một lượt Windows để lại duy nhất `server.log` sau khi DB đã dừng và data directory đã xóa. Đã kiểm tra đúng đường dẫn tạm, không còn PID, rồi xóa phần dư; runner thêm retry cho EPERM/EBUSY/ENOTEMPTY.
- Kiểm tra sau lượt cuối: **0 thư mục `flowboard-pbi047-*`** trong temp scope và **0 listener port 4179**. Browser context, Vite và Fastify được đóng ở teardown; dữ liệu/storage fixture đã bị dọn.
- Bộ tài liệu commit chỉ giữ báo cáo, hai JSON tổng hợp/quan sát và tám ảnh đại diện/ảnh lỗi. Các ảnh `*-failure.png`, ảnh dư và ba JSON trace/checksum chi tiết đã được xóa theo yêu cầu dọn tài liệu. Lịch sử số liệu pass/fail/skip không bị xóa; xem `documentationCleanup` trong validation JSON.

## Chạy demo và kiểm thử lại

Demo FE hiện hữu:

```powershell
pnpm.cmd --filter web dev
```

Mở `http://localhost:5173/?data=mock`, dùng tài khoản demo hiện hữu. Luồng này chỉ là demo mock.

Tích hợp thật, từ root repo (cần PostgreSQL 18 và Chrome/Edge cài local):

```powershell
pnpm.cmd --filter @flowboard/api test:pbi047:local
pnpm.cmd --filter @flowboard/api test:pbi047:local --browser
```

Runner tự tạo DB/fixture, khởi động HTTP + Vite, mở browser sạch, chạy kiểm tra và dọn tài nguyên. Không cần `.env`, không gọi entry point API có dotenv. Mặc định PostgreSQL Windows ở `C:/Program Files/PostgreSQL/18/bin`; có thể truyền đường dẫn bin khác làm đối số vị trí. Port 4179 phải trống; runner không tái dùng hoặc dừng server của người khác.

Mock browser riêng cần một Vite server cô lập ở port 4179, sau đó chạy command Playwright ở bảng trên. Trong lượt này đã dùng server do harness đang sở hữu; browser context mock tách khỏi context kiểm tra API thật.

## Còn cần kiểm chứng trên Staging

- Migration 0015 thực sự đã được áp, quyền runtime với extension schema thực, TLS/network/proxy/cookie/origin của môi trường triển khai. Local không chứng minh các cấu hình này.
- Browser/device thật, Safari/Firefox, bàn phím ảo và IME thực tế; độ trễ mạng, session expiry theo đồng hồ và race giữa nhiều tab ở hạ tầng triển khai.
- Storage provider dùng chung, email delivery, notification có dữ liệu/real-time và lifecycle lời mời đầy đủ. Local chỉ dùng storage tạm và không gửi email.
- Nhóm phụ trách phân loại QA-ATTACH-01, QA-CAL-01. Regression cấu hình gốc xanh và QA-REG-02 đã sửa; cần điều tra riêng hai failure seed 9 QA-REG-03/04. Không có lượt kiểm chứng Staging trong lần điều tra này.

## File chính thay đổi

| File | Mục đích |
| --- | --- |
| [ProfilePage](../apps/web/src/features/profile/pages/ProfilePage.tsx) | Header/search trên Hồ sơ |
| [GlobalSearch](../apps/web/src/features/search/GlobalSearch.tsx) | Hotkey và kích hoạt khi focus trở lại |
| [useGlobalSearch](../apps/web/src/features/search/useGlobalSearch.ts) | Restart debounce sau cancellation, giữ phân trang khi focus nội bộ |
| [apiSession](../apps/web/src/features/auth/apiSession.ts) | Phân biệt identity với metadata cùng người dùng |
| [ThemeToggle](../apps/web/src/shared/components/ThemeToggle.tsx) | Fallback matchMedia |
| [GlobalSearch tests](../apps/web/src/features/search/__tests__/GlobalSearch.test.tsx), [profile route test](../apps/web/src/features/search/__tests__/profileSearch.test.tsx) | Hồi quy hotkey/focus/session/Profile |
| [Browser harness](../apps/web/integration/pbi047.browser.mts), [API test entry](../apps/api/tests/search.browser.test.mts) | HTTP/DB thật và ma trận UI |
| [PBI runner](../apps/api/scripts/test-pbi047-local.ts), [disposable runner](../apps/api/scripts/lib/disposable-postgres.ts) | Cờ browser, timeout/output/cleanup |
| [QA evidence](./qa/pbi-047/) | 8 ảnh, observations đủ 68 mẫu và số liệu kiểm thử |
| [Helper mở title](../apps/web/src/features/boards/test-utils/openCardFromTitle.ts), [Checklist test](../apps/web/src/features/boards/checklists/CardChecklists.test.tsx), [Comments test](../apps/web/src/features/boards/comments/CardComments.test.tsx) | Đồng bộ timer 350ms/React sau khi có trace và được duyệt |
| [Table preferences test](../apps/web/src/features/boards/table/tablePreferences.test.tsx) | Scope PUT đúng endpoint; dọn debounce/store/mock |
| [Kết quả sửa test](./qa/pbi-047/validation-results.json) | Tóm tắt audit assertion, lịch sử kết quả gốc/chẩn đoán và QA-REG-02 |
| [Modal test](../apps/web/src/features/boards/components/CardDetailsModal.test.tsx), [kết quả async act](./qa/pbi-047/validation-results.json) | Đồng bộ Board API/React đúng case đã duyệt; bốn lượt kiểm tra và failure messages/stack seed 9 còn lại |
