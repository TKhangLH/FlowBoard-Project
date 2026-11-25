-- Migration: Drop table_view_preferences (superseded by user_board_view_configs)
-- PBI-032: hidden_columns data migrated into user_board_view_configs.settings for view_type_id = 'table'
-- Safe to run: INSERT ... ON CONFLICT DO NOTHING avoids overwriting any existing PBI-032 config.

INSERT INTO user_board_view_configs (id, user_id, board_id, view_type_id, settings, is_last_active, updated_at)
SELECT
  gen_random_uuid(),
  user_id,
  board_id,
  'table',
  jsonb_build_object('hiddenColumns', hidden_columns),
  false,
  NOW()
FROM table_view_preferences
ON CONFLICT (user_id, board_id, view_type_id) DO NOTHING;

DROP TABLE IF EXISTS table_view_preferences;
