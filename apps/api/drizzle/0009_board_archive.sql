-- PBI-040 additive upgrade: soft-delete archive support for boards.
ALTER TABLE "boards" ADD COLUMN IF NOT EXISTS "is_archived" boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "idx_boards_workspace_archived" ON "boards" ("workspace_id", "is_archived");
