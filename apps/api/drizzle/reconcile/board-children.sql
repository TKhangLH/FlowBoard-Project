-- Review artifact only, not registered in the migration journal and not executed.
-- Prerequisite: Board/board_members schema from PBI-008 has been reconciled.
-- Do not run db/migrations/001_create_board_membership.sql: its Board conflicts with 008.
BEGIN;
CREATE TABLE IF NOT EXISTS lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The historical draft may already have cards without description.
ALTER TABLE cards ADD COLUMN IF NOT EXISTS description TEXT;
COMMIT;
