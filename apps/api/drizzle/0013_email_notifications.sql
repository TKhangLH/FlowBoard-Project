-- PBI-050 additive upgrade: email notification preferences & notification email job types.
ALTER TABLE "email_jobs" DROP CONSTRAINT IF EXISTS "email_jobs_type_valid";
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_type_valid"
  CHECK (job_type IN ('reset_password', 'invitation', 'verify_email', 'card_assigned', 'card_comment', 'comment_mention'));

CREATE TABLE IF NOT EXISTS "email_notification_preferences" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "card_assigned" boolean NOT NULL DEFAULT true,
  "card_comment" boolean NOT NULL DEFAULT true,
  "comment_mention" boolean NOT NULL DEFAULT true,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
