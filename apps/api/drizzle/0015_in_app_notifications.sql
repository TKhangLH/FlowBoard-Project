-- PBI-048 additive upgrade: in-app notifications table & due_soon email job support.
ALTER TABLE "email_jobs" DROP CONSTRAINT IF EXISTS "email_jobs_type_valid";
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_type_valid"
  CHECK (job_type IN ('reset_password', 'invitation', 'verify_email', 'card_assigned', 'card_comment', 'comment_mention', 'card_due_soon'));

ALTER TABLE "email_notification_preferences"
  ADD COLUMN IF NOT EXISTS "due_soon" boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "message" text NOT NULL,
  "board_id" uuid REFERENCES "boards"("id") ON DELETE SET NULL,
  "card_id" uuid REFERENCES "cards"("id") ON DELETE SET NULL,
  "comment_id" uuid REFERENCES "card_comments"("id") ON DELETE SET NULL,
  "is_read" boolean NOT NULL DEFAULT false,
  "read_at" timestamptz,
  "dedupe_key" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "notifications_type_valid"
    CHECK (type IN ('card_assigned', 'card_comment', 'comment_mention', 'invitation', 'due_soon'))
);

CREATE INDEX IF NOT EXISTS "idx_notifications_user_created"
  ON "notifications" (user_id, created_at DESC, id);
CREATE INDEX IF NOT EXISTS "idx_notifications_user_unread"
  ON "notifications" (user_id)
  WHERE is_read = false;
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_dedupe_key_unique"
  ON "notifications" (dedupe_key)
  WHERE dedupe_key IS NOT NULL;
