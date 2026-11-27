-- PBI-048 additive upgrade: 2-minute comment coalescing for in-app notifications.
ALTER TABLE "notifications"
  ADD COLUMN IF NOT EXISTS "updated_at" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS "group_count" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "group_actors" jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Backfill updated_at to created_at for existing notifications so sort order is preserved.
UPDATE "notifications"
SET "updated_at" = "created_at"
WHERE "group_count" = 1;

CREATE INDEX IF NOT EXISTS "idx_notifications_user_updated"
  ON "notifications" (user_id, updated_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS "idx_notifications_comment_coalesce"
  ON "notifications" (user_id, card_id, created_at DESC)
  WHERE type = 'card_comment' AND is_read = false;
