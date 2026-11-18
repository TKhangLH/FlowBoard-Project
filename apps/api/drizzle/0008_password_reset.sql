-- PBI-042 additive upgrade. Requires existing Auth tables and PBI-041 email_jobs.
-- Apply ONCE in a reviewed transaction; baseline db:migrate does not apply this file.
ALTER TABLE "users" ADD COLUMN "auth_version" integer NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD CONSTRAINT "users_auth_version_nonnegative" CHECK (auth_version >= 0);

CREATE TABLE "password_reset_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "created_at" timestamptz NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "password_reset_expiry_valid" CHECK (expires_at > created_at),
  CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "password_reset_hash_unique" ON "password_reset_tokens" (token_hash);
CREATE UNIQUE INDEX "password_reset_one_active" ON "password_reset_tokens" (user_id)
  WHERE used_at IS NULL AND revoked_at IS NULL;
CREATE INDEX "password_reset_expiry_idx" ON "password_reset_tokens" (expires_at,id);

CREATE TABLE "password_reset_limits" (
  "identifier_hash" text PRIMARY KEY,
  "window_started_at" timestamptz NOT NULL,
  "request_count" integer NOT NULL,
  CONSTRAINT "password_reset_count_valid" CHECK (request_count BETWEEN 1 AND 4)
);
CREATE INDEX "password_reset_limits_window_idx" ON "password_reset_limits" (window_started_at,identifier_hash);
