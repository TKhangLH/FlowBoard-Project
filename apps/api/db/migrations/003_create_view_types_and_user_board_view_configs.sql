BEGIN;

CREATE TABLE IF NOT EXISTS view_types (
  id varchar(50) PRIMARY KEY,
  code varchar(20) NOT NULL UNIQUE,
  name text NOT NULL,
  is_active boolean DEFAULT true NOT NULL
);

-- Seed initial 4 view types
INSERT INTO view_types (id, code, name, is_active)
VALUES
  ('kanban', 'VIEW_KANBAN', 'Bảng Kanban', true),
  ('table', 'VIEW_TABLE', 'Dạng Bảng', true),
  ('list', 'VIEW_LIST', 'Dạng Danh sách', true),
  ('calendar', 'VIEW_CALENDAR', 'Dạng Lịch', true)
ON CONFLICT (id) DO UPDATE SET
  code = EXCLUDED.code,
  name = EXCLUDED.name,
  is_active = EXCLUDED.is_active;

CREATE TABLE IF NOT EXISTS user_board_view_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  view_type_id varchar(50) NOT NULL REFERENCES view_types(id) ON DELETE RESTRICT,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_last_active boolean NOT NULL DEFAULT false,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_board_view UNIQUE (user_id, board_id, view_type_id)
);

CREATE INDEX IF NOT EXISTS idx_user_board_view_configs_user_board ON user_board_view_configs (user_id, board_id);

COMMIT;
