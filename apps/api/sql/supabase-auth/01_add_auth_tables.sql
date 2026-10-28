-- REVIEW DRAFT: additive adoption of an existing public.users, not Drizzle 0000.
-- One-shot deployment. Existing auth app tables cause a STOP for separate review.
-- Does not touch auth.*, grants, existing policies/types/defaults or account rows.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = to_regclass('public.users') AND relkind IN ('r', 'p')) THEN
    RAISE EXCEPTION 'STOP: public.users must already be an ordinary/partitioned table';
  END IF;
  IF to_regclass('public.login_attempts') IS NOT NULL
    OR to_regclass('public.refresh_tokens') IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: an auth app table already exists; compare metadata before preparing a narrower migration';
  END IF;
END;
$guard$;

-- Bounds waiting and prevents concurrent DDL/data changes during these checks.
-- Requires a reviewed maintenance window; lock_timeout failure rolls back everything.
LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;

DO $compatibility$
DECLARE expected record;
BEGIN
  -- Accept varchar/text without conversion. Do not require/change UUID/default expressions.
  FOR expected IN SELECT * FROM (VALUES
    ('id', ARRAY['uuid']::text[], true),
    ('full_name', ARRAY['text', 'varchar']::text[], true),
    ('email', ARRAY['text', 'varchar']::text[], true),
    ('password_hash', ARRAY['text', 'varchar']::text[], false),
    ('email_verified_at', ARRAY['timestamptz']::text[], false),
    ('created_at', ARRAY['timestamptz']::text[], true),
    ('updated_at', ARRAY['timestamptz']::text[], true)
  ) AS e(column_name, accepted_types, require_not_null)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute a
      JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
      WHERE a.attrelid = 'public.users'::regclass AND a.attname = expected.column_name
        AND a.attnum > 0 AND NOT a.attisdropped
        AND t.typnamespace = 'pg_catalog'::regnamespace
        AND t.typname = ANY(expected.accepted_types)
        AND (NOT expected.require_not_null OR a.attnotnull)
    ) THEN
      RAISE EXCEPTION 'STOP: public.users column % needs compatibility review; no automatic conversion', expected.column_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint k
    JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attname = 'id'
    WHERE k.conrelid = 'public.users'::regclass AND k.contype = 'p'
      AND k.convalidated AND k.conkey = ARRAY[a.attnum]::smallint[]
  ) THEN
    RAISE EXCEPTION 'STOP: expected the existing users primary key on id; do not replace existing keys';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.users'::regclass AND attname = 'failed_login_count'
      AND attnum > 0 AND NOT attisdropped
      AND (atttypid <> 'integer'::regtype OR NOT attnotnull)) THEN
    RAISE EXCEPTION 'STOP: existing failed_login_count must be reviewed; expected integer NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.users'::regclass AND a.attname = 'failed_login_count'
      AND a.attnum > 0 AND NOT a.attisdropped
      AND (d.oid IS NULL OR pg_get_expr(d.adbin, d.adrelid) <> '0')) THEN
    RAISE EXCEPTION 'STOP: existing failed_login_count default needs review; expected zero, no automatic change';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.users'::regclass AND attname = 'locked_until'
      AND attnum > 0 AND NOT attisdropped
      AND (atttypid <> 'timestamptz'::regtype OR attnotnull)) THEN
    RAISE EXCEPTION 'STOP: existing locked_until must be reviewed; expected nullable timestamptz';
  END IF;
END;
$compatibility$;

-- IF NOT EXISTS is safe here only after the explicit compatibility checks above.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS failed_login_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until timestamp with time zone;

CREATE TABLE public.login_attempts (
  identifier_hash text PRIMARY KEY NOT NULL,
  failed_login_count integer NOT NULL DEFAULT 0,
  locked_until timestamp with time zone,
  updated_at timestamp with time zone NOT NULL,
  CONSTRAINT attempts_failed_count_positive CHECK (failed_login_count >= 0)
);

CREATE TABLE public.refresh_tokens (
  id uuid PRIMARY KEY NOT NULL,
  user_id uuid NOT NULL,
  family_id uuid NOT NULL,
  token_hash text NOT NULL,
  created_at timestamp with time zone NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone,
  revoked_at timestamp with time zone,
  CONSTRAINT refresh_tokens_token_hash_unique UNIQUE (token_hash),
  CONSTRAINT refresh_expiry_after_creation CHECK (expires_at > created_at),
  CONSTRAINT refresh_tokens_user_id_users_id_fk
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX login_attempts_cleanup_idx
  ON public.login_attempts USING btree (updated_at, identifier_hash);
CREATE INDEX refresh_user_family_idx
  ON public.refresh_tokens USING btree (user_id, family_id);
CREATE INDEX refresh_expiry_idx ON public.refresh_tokens USING btree (expires_at);

-- Public-schema tables may inherit Data API grants on Supabase. Deny ordinary
-- role access until policies are separately reviewed; never disable users RLS.
-- The table owner bypasses RLS unless FORCE RLS is enabled (not done here).
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refresh_tokens ENABLE ROW LEVEL SECURITY;

COMMIT;
