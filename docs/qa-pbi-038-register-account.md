# Kế hoạch & Kịch bản Kiểm thử QA — [PBI-038] Đăng ký tài khoản người dùng

Tài liệu đặc tả kiểm thử dành cho đội ngũ QA/Tester kiểm tra và nghiệm thu tính năng **[PBI-038] Đăng ký tài khoản người dùng (Register Account)** của FlowBoard.

- **Feature BDD nguồn:** [docs/features/dang_nhap.feature](./features/dang_nhap.feature) (Dòng 3 - 65)
- **API Endpoint:** `POST /api/auth/register` (xem [docs/api-contract.md](./api-contract.md))
- **Mã nguồn Backend:** `apps/api/src/app.ts`, `apps/api/src/auth.ts`, `apps/api/src/db/repository.ts`
- **Mã nguồn Frontend:** `apps/web/src/features/auth/components/RegisterForm.tsx`, `LoginPage.tsx`, `useAuthStore.ts`
- **Bộ test tự động:**
  - Backend: `apps/api/tests/register.test.ts` (6 test cases)
  - Frontend: `apps/web/src/features/auth/components/__tests__/RegisterForm.test.tsx` (7 test cases)

---

## 1. Ma trận Truy vết Yêu cầu (Traceability Matrix)

| BDD Scenario | Mã Test Case (QA) | Tên kịch bản | Mức độ ưu tiên | Tự động hóa (Automated) |
| :--- | :--- | :--- | :---: | :---: |
| **Scenario 1** | **TC-01** | Đăng ký thành công bằng Email, Mật khẩu & Tự động đăng nhập | P0 (Critical) | Backend + Frontend |
| **Scenario 3** | **TC-02** | Ngăn chặn đăng ký khi Email đã tồn tại (Duplicate 409 Conflict) | P0 (Critical) | Backend + Frontend |
| **Scenario 4** | **TC-03** | Thất bại với Email không hợp lệ (Invalid Email Format 400) | P1 (High) | Backend + Frontend |
| **Scenario 5** | **TC-04** | Thất bại với Mật khẩu yếu (Weak Password Policy 400) | P1 (High) | Backend + Frontend |
| *Luật nghiệp vụ* | **TC-05** | Thất bại khi Xác nhận mật khẩu không khớp | P1 (High) | Backend + Frontend |
| *Luật nghiệp vụ* | **TC-06** | Thất bại khi Tên đầy đủ để trống hoặc toàn khoảng trắng | P1 (High) | Backend + Frontend |
| *Bảo mật biên* | **TC-07** | Chặn Origin lạ (403) và Content-Type không phải JSON (415) | P2 (Medium) | Backend |

---

## 2. Chi tiết Kịch bản Kiểm thử QA

### TC-01: Đăng ký thành công với thông tin hợp lệ (Happy Path & Auto-login)
* **Mục tiêu:** Xác nhận người dùng đăng ký tài khoản thành công với thông tin cơ bản đầy đủ và được tự động đăng nhập vào ứng dụng ngay lập tức mà không cần qua bước đăng nhập lại.
* **Tiền điều kiện:** 
  - Người dùng đang ở màn hình Đăng ký tài khoản (`/` chế độ Đăng ký).
  - Email kiểm thử chưa từng tồn tại trong hệ thống.
* **Dữ liệu đầu vào:**
  - **Tên đầy đủ:** `Nguyễn Văn A`
  - **Email:** `nguyenvana@example.com` (hoặc email hợp lệ bất kỳ chưa đăng ký)
  - **Mật khẩu:** `Matkhau@123`
  - **Xác nhận mật khẩu:** `Matkhau@123`
* **Các bước thực hiện:**
  1. Nhập lần lượt 4 trường dữ liệu trên.
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - **Giao diện:** Nút submit hiển thị trạng thái loading spinner (`Đang tạo tài khoản...`) và tạm thời bị vô hiệu hóa để chặn double-click.
  - **Hệ thống:** API trả về mã `201 Created` kèm payload `{ data: { user, accessToken } }`.
  - **Cookie:** Trình duyệt nhận được cookie `refresh_token` với cờ `HttpOnly`, `Path=/api/auth`.
  - **Bảo mật:** Mật khẩu trong DB được mã hóa bằng thuật toán Argon2id (chuỗi băm bắt đầu bằng `$argon2id$v=19$...`, tuyệt đối không lưu dạng văn bản rõ).
  - **Điều hướng:** Người dùng được chuyển hướng trực tiếp vào trang Workspace chính (Dashboard) với đầy đủ thông tin tên và email vừa đăng ký.

---

### TC-02: Ngăn chặn đăng ký trùng lặp Email (Duplicate Email Conflict 409)
* **Mục tiêu:** Đảm bảo hệ thống duy trì tính duy nhất của Email định danh và hướng dẫn người dùng chuyển sang Đăng nhập một cách thuận tiện.
* **Tiền điều kiện:** Email `existing@example.com` đã được tạo sẵn trong hệ thống.
* **Dữ liệu đầu vào:**
  - **Tên đầy đủ:** `Nguyễn Văn B`
  - **Email:** `existing@example.com` (thử cả biến thể chữ hoa `EXISTING@EXAMPLE.COM`)
  - **Mật khẩu:** `NewPassword@456`
  - **Xác nhận mật khẩu:** `NewPassword@456`
* **Các bước thực hiện:**
  1. Nhập thông tin với email đã tồn tại.
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - Không có tài khoản mới nào được tạo trong DB.
  - API trả về mã lỗi `409 Conflict`.
  - Giao diện hiển thị banner cảnh báo màu vàng với nội dung chính xác:
    > *"Email này đã được sử dụng. Bạn có muốn đăng nhập không?"*
  - Xuất hiện nút liên kết **"Đăng nhập với email này"**. Khi nhấp vào, giao diện tự động chuyển sang tab Đăng nhập và điền sẵn email `existing@example.com` vào ô Email.

---

### TC-03: Thất bại với Email không đúng định dạng (Invalid Email Format 400)
* **Mục tiêu:** Ngăn chặn các địa chỉ email rác hoặc sai chuẩn RFC trước khi lưu trữ vào hệ thống.
* **Tiền điều kiện:** Đang ở form Đăng ký.
* **Dữ liệu đầu vào:**
  - **Email thử nghiệm:** `invalid-email`, `user@`, `@example.com`, `user@.com`, `user name@example.com`
  - Các trường Tên, Mật khẩu, Xác nhận mật khẩu nhập đúng quy chuẩn.
* **Các bước thực hiện:**
  1. Nhập email sai định dạng.
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - Form chặn gửi hoặc API trả về mã `400 Bad Request`.
  - Dưới ô nhập Email hiển thị dòng thông báo lỗi màu đỏ:
    > *"Vui lòng nhập email hợp lệ."*
  - Con trỏ tự động focus về ô Email để người dùng sửa lại.

---

### TC-04: Thất bại với Mật khẩu yếu (Password Complexity Policy 400)
* **Mục tiêu:** Bắt buộc mật khẩu phải đạt tiêu chuẩn an ninh cao, chống tấn công brute-force và rò rỉ thông tin.
* **Tiền điều kiện:** Đang ở form Đăng ký.
* **Dữ liệu đầu vào:**
  - Thử các trường hợp mật khẩu yếu:
    1. Dưới 8 ký tự: `123`, `Abc@1`, `Aa1!`
    2. Đủ 8 ký tự nhưng thiếu chữ hoa: `abcdefg@1`
    3. Đủ 8 ký tự nhưng thiếu chữ thường: `ABCDEFG@1`
    4. Đủ 8 ký tự nhưng thiếu số: `Abcdefgh@`
    5. Đủ 8 ký tự nhưng thiếu ký tự đặc biệt: `Abcdefg1`
  - Tên đầy đủ và Email hợp lệ.
* **Các bước thực hiện:**
  1. Nhập mật khẩu yếu vào ô "Mật khẩu" và "Xác nhận mật khẩu".
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - Hệ thống từ chối đăng ký (mã lỗi `400 Bad Request`).
  - Dưới ô nhập Mật khẩu hiển thị thông báo lỗi chuẩn xác:
    > *"Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt."*
  - Tài khoản không được tạo.

---

### TC-05: Thất bại khi Xác nhận mật khẩu không khớp
* **Mục tiêu:** Giúp người dùng không bị gõ nhầm mật khẩu mà không hay biết khi đăng ký.
* **Tiền điều kiện:** Đang ở form Đăng ký.
* **Dữ liệu đầu vào:**
  - **Mật khẩu:** `ValidPass@123`
  - **Xác nhận mật khẩu:** `MismatchPass@456`
* **Các bước thực hiện:**
  1. Nhập 2 mật khẩu khác nhau.
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - Form từ chối gửi lên server.
  - Dưới ô "Xác nhận mật khẩu" hiển thị lỗi:
    > *"Mật khẩu xác nhận không khớp."*

---

### TC-06: Thất bại khi bỏ trống Tên đầy đủ
* **Mục tiêu:** Đảm bảo mọi người dùng đều có tên hiển thị trên hệ thống bảng Kanban.
* **Tiền điều kiện:** Đang ở form Đăng ký.
* **Dữ liệu đầu vào:**
  - **Tên đầy đủ:** Để trống hoặc nhập toàn ký tự khoảng trắng `"   "`.
  - Email và mật khẩu hợp lệ.
* **Các bước thực hiện:**
  1. Để trống trường Tên đầy đủ.
  2. Nhấp vào nút **"Đăng ký"**.
* **Kết quả mong đợi:**
  - Dưới ô Tên đầy đủ hiển thị thông báo:
    > *"Vui lòng nhập tên đầy đủ."*
  - Tài khoản không được tạo.

---

### TC-07: Kiểm tra an ninh biên API (Edge & Header Security)
* **Mục tiêu:** Đảm bảo API chỉ chấp nhận request từ domain hợp lệ và định dạng dữ liệu chuẩn JSON.
* **Dữ liệu & Bước thực hiện qua Postman / cURL:**
  1. Gửi request có header `Origin: https://evil-site.com` tới `POST /api/auth/register`  
     -> **Kết quả mong đợi:** `403 Forbidden` (`{"error": {"message": "Nguồn yêu cầu không được phép."}}`).
  2. Gửi request có `Content-Type: text/plain` thay vì `application/json`  
     -> **Kết quả mong đợi:** `415 Unsupported Media Type` (`{"error": {"message": "Yêu cầu phải dùng application/json."}}`).

---

## 3. Hướng dẫn QA chạy Kiểm thử tự động (Automated Test Execution)

QA có thể chạy bộ kiểm thử tự động độc lập ngay trên máy local bằng các lệnh:

```powershell
# 1. Chạy toàn bộ 51 tests kiểm thử bảo mật & đăng ký của Backend
pnpm --filter api test tests/register.test.ts tests/auth.test.ts

# 2. Chạy bộ 7 tests kiểm thử form đăng ký của Frontend
pnpm --filter web test src/features/auth/components/__tests__/RegisterForm.test.tsx

# 3. Kiểm tra kiểm tra lỗi cú pháp và kiểu dữ liệu
pnpm --filter web typecheck
pnpm --filter web lint
```

---

## 4. Bảng Kiểm Tra Nghiệm Thu (QA Sign-off Checklist)

- [ ] **TC-01 (Happy Path):** Đăng ký tài khoản thành công và tự động chuyển hướng vào Workspace.
- [ ] **TC-02 (Duplicate Email):** Trả về mã 409 khi email đã tồn tại, hiển thị câu thông báo chuẩn BDD và có nút chuyển sang Đăng nhập.
- [ ] **TC-03 (Email Format):** Chặn các email sai cú pháp RFC và báo lỗi *"Vui lòng nhập email hợp lệ."*.
- [ ] **TC-04 (Password Policy):** Bắt buộc đủ 4 điều kiện (hoa, thường, số, ký tự đặc biệt) và tối thiểu 8 ký tự.
- [ ] **TC-05 (Confirm Password):** Báo lỗi *"Mật khẩu xác nhận không khớp."* nếu 2 ô mật khẩu khác nhau.
- [ ] **TC-06 (Full Name Required):** Báo lỗi *"Vui lòng nhập tên đầy đủ."* nếu tên để trống hoặc toàn khoảng trắng.
- [ ] **UX/UI:** Các nút ẩn/hiện mật khẩu hoạt động độc lập và mượt mà; form chuyển đổi qua lại giữa Đăng nhập và Đăng ký ổn định.
