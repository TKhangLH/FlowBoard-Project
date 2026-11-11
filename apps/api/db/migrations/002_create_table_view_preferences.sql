BEGIN;

CREATE TABLE table_view_preferences (
  board_id uuid NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hidden_columns text[] NOT NULL,
  PRIMARY KEY (board_id, user_id)
);

CREATE INDEX idx_table_view_preferences_user ON table_view_preferences (user_id);

COMMIT;
