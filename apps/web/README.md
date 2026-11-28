# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## FlowBoard API

Run the API and web app from the repository root with `pnpm dev`. The Vite development server proxies `/api` requests to `http://localhost:3001`, so the frontend uses same-origin paths such as `/api/auth/login` and `/api/workspaces`.

The API must have its PostgreSQL schema initialized and accept the web origin `http://localhost:5173`. Email/password sign-in is available by default. To enable Google sign-in, follow the [local and server setup guide](../../docs/google-sign-in.md).

### Chọn mock data hoặc API thật

- **Mock:** chạy `pnpm dev`, rồi mở `http://localhost:5173/?data=mock`. Đăng nhập bằng `demo@flowboard.local` / `demo123`. Auth và Workspace được giả lập trong trình duyệt; dữ liệu tạo mới sẽ mất khi tải lại trang. Board dùng dữ liệu mẫu và được lưu riêng trong local storage. Muốn chỉ chạy FE, không khởi động API, dùng `pnpm --filter web dev`.
- **API thật:** chạy `pnpm dev`, rồi mở `http://localhost:5173/` (không có `?data=mock`). Frontend gọi API qua `src/api.ts`; Vite chuyển tiếp `/api` đến `http://localhost:3001` theo cấu hình `vite.config.ts`.
- Chế độ được nhận diện tại `src/dataMode.ts`. Mock API cho Auth/Workspace nằm ở `src/mock/mockApi.ts`; dữ liệu Board mẫu nằm ở `src/features/boards/data/mockBoards.ts`.

Backend hiện chưa có API Board. Vì vậy ở chế độ API thật, danh sách Board không lấy dữ liệu mẫu và thao tác tạo Board báo rõ API chưa được triển khai. Cần bổ sung endpoint Board ở backend và kết nối store Board trước khi dùng Board với dữ liệu thật.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
