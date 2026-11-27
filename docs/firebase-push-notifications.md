# Firebase Cloud Messaging cho thông báo trình duyệt

FlowBoard đã có chuông thông báo realtime trong ứng dụng. Firebase Cloud Messaging (FCM) bổ sung thông báo của hệ điều hành khi người dùng cho phép và đưa FlowBoard ra nền. Nội dung thông báo vẫn được lưu trong PostgreSQL như trước.

## 1. Tạo cấu hình Firebase

1. Tạo Firebase project hoặc chọn project hiện có trong [Firebase Console](https://console.firebase.google.com/).
2. Thêm một Web App và lấy các trường cấu hình web: `apiKey`, `authDomain`, `projectId`, `messagingSenderId`, `appId`.
3. Vào **Project settings → Cloud Messaging → Web configuration → Web Push certificates** và tạo VAPID key pair. Chỉ dùng **public key** ở phía trình duyệt.
4. Trong Cloud Messaging, bật Cloud Messaging API cho project. FCM Web cũng cần FCM Registration API; project mới thường đã bật API này.
5. Đảm bảo domain triển khai dùng HTTPS. `localhost` được trình duyệt cho phép khi phát triển cục bộ.

## 2. Cấu hình frontend

Vite của repo tắt việc tự nạp `.env` (`envDir: false`) để tránh đưa biến môi trường không liên quan vào bundle. Cấu hình dưới đây phải được đặt trong môi trường của tiến trình build frontend hoặc build Docker:

| Biến | Giá trị lấy từ Firebase |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | Web App `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | Web App `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | Web App `projectId` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Web App `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | Web App `appId` |
| `VITE_FIREBASE_VAPID_KEY` | Public key ở Web Push certificates |

Các biến `VITE_` được đóng vào bundle khi build. Đặt chúng ở cấu hình build của Vercel/CI hoặc môi trường shell trước khi chạy `pnpm --filter web build`. Với Docker Compose, đặt các biến build này trong môi trường chạy `docker compose build`.

Web App config và VAPID **public key** không phải thông tin xác thực để gửi push. Không đặt service account private key trong bất kỳ biến `VITE_` nào.

## 3. Cấu hình Firebase Admin ở API

API dùng Application Default Credentials (ADC), không cần chép service account JSON vào repository.

- Đặt `FIREBASE_PROJECT_ID` bằng project ID của Firebase project.
- Khi chạy trên Google Cloud, gán cho service identity quyền gửi FCM (Firebase Cloud Messaging API Admin).
- Khi phát triển local, dùng ADC của tài khoản có quyền phù hợp, hoặc đặt `GOOGLE_APPLICATION_CREDENTIALS` trỏ đến file credential nằm ngoài repository. Không commit hoặc gửi file đó qua chat.
- Trong container, credential path phải trỏ đến file được mount/đưa vào bằng secret mechanism của nền tảng. `docker-compose.yml` truyền project ID; việc mount credential cần theo cấu hình secret của môi trường triển khai.

Nếu API chưa có `FIREBASE_PROJECT_ID`, endpoint bật thông báo sẽ trả trạng thái chưa cấu hình thay vì báo đăng ký thành công. Các notification trong app vẫn hoạt động như trước.

## 4. Áp dụng migration và chạy

Áp dụng migration bổ sung [0018_firebase_push_installations.sql](../apps/api/drizzle/0018_firebase_push_installations.sql) sau khi bảng `users` tồn tại. Với database local cô lập, khi `LOCAL_DATABASE_URL` đã trỏ đúng database đó trong PowerShell, chạy:

```powershell
psql "$env:LOCAL_DATABASE_URL" --single-transaction --set=ON_ERROR_STOP=1 --file apps/api/drizzle/0018_firebase_push_installations.sql
```

Lệnh `pnpm --filter @flowboard/api db:migrate` hiện chỉ đối chiếu schema nền; lệnh đó **không** áp dụng migration 0018. Không dùng `db:push` để bỏ qua review và không chạy SQL trên database dùng chung nếu chưa được duyệt theo quy trình của repo.

Sau khi frontend được build với cấu hình Firebase và API có quyền gửi FCM:

1. Chạy FlowBoard và đăng nhập.
2. Mở chuông thông báo, bấm **Bật** trong mục “Thông báo trên trình duyệt”, rồi cho phép quyền trên trình duyệt.
3. Đưa tab FlowBoard ra nền và tạo một hoạt động sinh thông báo (ví dụ được gán vào card).
4. Bấm thông báo hệ điều hành để mở card liên quan. Bấm **Tắt** trong cùng mục để xóa đăng ký thiết bị.

Đăng ký lưu Firebase Installation ID theo người dùng đang đăng nhập. Backend gửi data message; service worker hiển thị notification nền và điều hướng về board/card tương ứng.

## 5. Cách hoạt động trong repo

- `POST /api/push/installations` lưu Installation ID của thiết bị hiện tại cho tài khoản đã đăng nhập.
- `DELETE /api/push/installations` xóa đúng Installation ID của tài khoản hiện tại.
- Khi một bản ghi in-app notification được tạo mới, API gửi FCM best-effort; lỗi push không làm hỏng thao tác tạo notification.
- Migration tạo bảng `firebase_push_installations`; xóa người dùng sẽ xóa đăng ký thiết bị của họ.

Tham khảo tài liệu chính thức: [bắt đầu với FCM Web](https://firebase.google.com/docs/cloud-messaging/web/get-started), [nhận message trên Web](https://firebase.google.com/docs/cloud-messaging/web/receive-messages) và [gửi message bằng Admin SDK](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk).
