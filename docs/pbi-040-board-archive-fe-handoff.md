# API Contract — [PBI-040] Lưu trữ, Khôi phục & Xóa vĩnh viễn Board (FE Handoff)

Tài liệu giao tiếp Backend → Frontend (cho Thuật nối UI mục **"Board đã lưu trữ"** và các nút **Lưu trữ / Khôi phục / Xóa**).

Tất cả endpoint bên dưới yêu cầu header `Authorization: Bearer <accessToken>`.

---

## 1. Lấy danh sách Board đang hoạt động / đã lưu trữ
- **Endpoint:** `GET /api/workspaces/:workspaceId/boards`
- **Query params:**
  - Mặc định (hoặc `?archived=false`): chỉ trả về các Board đang hoạt động (`isArchived: false`).
  - `?archived=true`: trả về danh sách các Board đã lưu trữ (`isArchived: true`) để hiển thị ở mục **"Board đã lưu trữ"**.
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "id": "uuid",
        "workspaceId": "uuid",
        "name": "Dự án FlowBoard",
        "description": null,
        "isArchived": false,
        "role": "Admin",
        "createdAt": "2026-11-18T00:00:00.000Z",
        "updatedAt": "2026-11-18T00:00:00.000Z"
      }
    ]
  }
  ```
  > Gợi ý FE: Dùng trường `role === 'Admin'` để quyết định hiển thị hay ẩn/disable các nút **Lưu trữ Board**, **Khôi phục Board**, **Xóa vĩnh viễn Board**.

---

## 2. Kiểm tra / Lấy chi tiết 1 Board
- **Endpoint:** `GET /api/boards/:boardId`
- **Response `200 OK`:** trả về thông tin Board + `role` nếu Board đang hoạt động.
- **Response `403 Forbidden` (khi Board đã lưu trữ):**
  ```json
  {
    "error": {
      "message": "Board này đã được lưu trữ"
    }
  }
  ```

---

## 3. Lưu trữ Board (chỉ Admin)
- **Endpoint:** `PATCH /api/boards/:boardId/archive`
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "id": "uuid",
      "workspaceId": "uuid",
      "name": "Dự án FlowBoard",
      "isArchived": true,
      "activity": "Admin User đã lưu trữ Board 'Dự án FlowBoard'"
    }
  }
  ```
- **Errors:**
  - `403` (Member / Observer): `"Chỉ Admin của Board mới có quyền thực hiện thao tác này."`
  - `404`: `"Không tìm thấy bảng."`
  - `500`: `"Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau."`

---

## 4. Khôi phục Board (chỉ Admin)
- **Endpoint:** `PATCH /api/boards/:boardId/restore`
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "id": "uuid",
      "workspaceId": "uuid",
      "name": "Dự án FlowBoard",
      "isArchived": false,
      "activity": "Admin User đã khôi phục Board 'Dự án FlowBoard'"
    }
  }
  ```
- **Errors:** `403` / `404` / `500` tương tự mục 3.

---

## 5. Xóa vĩnh viễn Board (chỉ Admin)
- **Endpoint:** `DELETE /api/boards/:boardId`
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "id": "uuid",
      "deleted": true,
      "activity": "Admin User đã xóa vĩnh viễn Board 'Dự án FlowBoard'"
    }
  }
  ```
- **Errors:**
  - `403` (Member / Observer): `"Chỉ Admin của Board mới có quyền thực hiện thao tác này."`
  - `404`: `"Không tìm thấy bảng."`
  - `500`: `"Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau."`
