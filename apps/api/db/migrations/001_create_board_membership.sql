-- PBI-009 / Issue #45 — Schema thành viên theo từng Board
-- Vai trò chỉ có ý nghĩa đối với cặp (user_id, board_id).
-- Không suy quyền Board từ Workspace, từ người tạo hoặc từ role chung của user.
-- Bản thiết kế chờ review; cột/FK có thể thay đổi khi đồng bộ với schema PBI-006 (users).

CREATE TABLE IF NOT EXISTS boards (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  created_by UUID NOT NULL, -- tham chiếu users(id) sau khi schema PBI-006 landing (chưa có FK để tránh phụ thuộc chéo PBI)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS board_members (
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL, -- tham chiếu users(id) sau khi schema PBI-006 landing (chưa có FK)
  role TEXT NOT NULL CHECK (role IN ('Admin', 'Member', 'Observer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);

-- Các bảng dưới đây tối thiểu để BoardResourceReader (findList/findCard) có thể
-- giải quyết List/Card về Board của chúng khi guard chạy end-to-end. Bộ cột là
-- tạm thời và sẽ xem lại cùng thiết kế API Board CRUD sau.

CREATE TABLE IF NOT EXISTS lists (
  id UUID PRIMARY KEY,
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cards (
  id UUID PRIMARY KEY,
  list_id UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
