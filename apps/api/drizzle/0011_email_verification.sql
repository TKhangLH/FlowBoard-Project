-- PBI-044 additive upgrade: email verification tokens, resend limits, and verify_email outbox type.
ALTER TABLE "email_jobs" DROP CONSTRAINT IF EXISTS "email_jobs_type_valid";
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_type_valid"
  CHECK (job_type IN ('reset_password', 'invitation', 'verify_email'));

CREATE TABLE IF NOT EXISTS "email_verification_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "email_verification_expiry_valid" CHECK (expires_at > created_at),
  CONSTRAINT "email_verification_tokens_user_id_users_id_fk"
    FOREIGN KEY (user_id) REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "email_verification_hash_unique"
  ON "email_verification_tokens" (token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS "email_verification_one_active"
  ON "email_verification_tokens" (user_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS "email_verification_expiry_idx"
  ON "email_verification_tokens" (expires_at, id);

CREATE TABLE IF NOT EXISTS "email_verification_limits" (
  "identifier_hash" text PRIMARY KEY,
  "window_started_at" timestamptz NOT NULL,
  "request_count" integer NOT NULL,
  CONSTRAINT "email_verification_count_valid" CHECK (request_count BETWEEN 1 AND 4)
);
CREATE INDEX IF NOT EXISTS "email_verification_limits_window_idx"
  ON "email_verification_limits" (window_started_at, identifier_hash);
