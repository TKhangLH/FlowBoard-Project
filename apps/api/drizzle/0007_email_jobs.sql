-- PBI-041 additive migration. No shared DB execution authorized.
-- Apply once in a reviewed transaction; see docs/pbi-041-email-service-be.md.
-- The baseline reconciliation runner does NOT apply this file.
CREATE TABLE "email_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_type" text NOT NULL,
  "recipient" text NOT NULL,
  "payload_ciphertext" text,
  "status" text NOT NULL DEFAULT 'pending',
  "attempts" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL,
  "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "locked_until" timestamptz,
  "locked_by" uuid,
  "idempotency_key" text NOT NULL,
  "last_error_code" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "sent_at" timestamptz,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "email_jobs_type_valid" CHECK (job_type IN ('reset_password', 'invitation')),
  CONSTRAINT "email_jobs_status_valid" CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  CONSTRAINT "email_jobs_attempts_valid" CHECK (attempts >= 0 AND max_attempts BETWEEN 1 AND 20 AND attempts <= max_attempts),
  CONSTRAINT "email_jobs_lease_valid" CHECK (
    (status = 'processing' AND locked_until IS NOT NULL AND locked_by IS NOT NULL) OR
    (status <> 'processing' AND locked_until IS NULL AND locked_by IS NULL)),
  CONSTRAINT "email_jobs_payload_valid" CHECK (
    (status IN ('pending', 'processing') AND payload_ciphertext IS NOT NULL) OR
    (status IN ('sent', 'failed') AND payload_ciphertext IS NULL)),
  CONSTRAINT "email_jobs_expiry_valid" CHECK (expires_at > created_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "email_jobs_idempotency_unique" ON "email_jobs" (idempotency_key);
--> statement-breakpoint
CREATE INDEX "email_jobs_pending_idx" ON "email_jobs" (next_attempt_at, created_at, id) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX "email_jobs_lease_idx" ON "email_jobs" (locked_until, id) WHERE status = 'processing';
--> statement-breakpoint
CREATE INDEX "email_jobs_expiry_idx" ON "email_jobs" (expires_at, id) WHERE status IN ('pending', 'processing');
--> statement-breakpoint
CREATE INDEX "email_jobs_cleanup_idx" ON "email_jobs" (updated_at, id) WHERE status IN ('sent', 'failed');
