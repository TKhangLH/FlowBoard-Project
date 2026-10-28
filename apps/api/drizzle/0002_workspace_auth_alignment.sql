ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "failed_login_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "locked_until" timestamp with time zone;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_failed_count_positive' AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE "users" ADD CONSTRAINT "users_failed_count_positive"
      CHECK ("failed_login_count" >= 0);
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "login_attempts" (
  "identifier_hash" text PRIMARY KEY NOT NULL,
  "failed_login_count" integer DEFAULT 0 NOT NULL,
  "locked_until" timestamp with time zone,
  "updated_at" timestamp with time zone NOT NULL,
  CONSTRAINT "attempts_failed_count_positive" CHECK ("failed_login_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "refresh_tokens" (
  "id" uuid PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "family_id" uuid NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "created_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "revoked_at" timestamp with time zone,
  CONSTRAINT "refresh_expiry_after_creation" CHECK ("expires_at" > "created_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refresh_user_family_idx"
  ON "refresh_tokens" USING btree ("user_id", "family_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refresh_expiry_idx"
  ON "refresh_tokens" USING btree ("expires_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "login_attempts_cleanup_idx"
  ON "login_attempts" USING btree ("updated_at", "identifier_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_normalized_email_unique"
  ON "users" USING btree (lower(btrim("email")));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workspaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "description" text,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_workspaces_owner"
  ON "workspaces" USING btree ("owner_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workspace_members" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
  "role" text NOT NULL,
  "joined_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workspace_members_role_valid" CHECK ("role" IN ('OWNER', 'ADMIN', 'MEMBER'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workspace_members_workspace_id_user_id_pk"
  ON "workspace_members" USING btree ("workspace_id", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_workspace_members_user"
  ON "workspace_members" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_workspace_members_workspace"
  ON "workspace_members" USING btree ("workspace_id");
