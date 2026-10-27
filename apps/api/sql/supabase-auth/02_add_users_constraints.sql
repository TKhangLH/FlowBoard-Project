-- REVIEW DRAFT, separate approval after 00_preflight and 01_add_auth_tables.
-- Existing matching/equivalent constraints need a narrower reviewed script, never DROP.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;

DO $data_guard$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.users'::regclass AND conname IN (
      'users_name_not_empty', 'users_email_not_empty', 'users_failed_count_positive'))
    OR to_regclass('public.users_normalized_email_unique') IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: target constraint/index name already exists; review definitions and apply only missing DDL';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users
    WHERE full_name IS NULL OR email IS NULL OR failed_login_count IS NULL
      OR length(btrim(full_name)) = 0 OR length(btrim(email)) = 0 OR failed_login_count < 0) THEN
    RAISE EXCEPTION 'STOP: user data violates required checks; obtain a separate data remediation decision';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users
    GROUP BY lower(btrim(email)) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'STOP: duplicate normalized emails; do not automatically edit or delete accounts';
  END IF;
END;
$data_guard$;

-- NOT VALID still enforces the CHECK for subsequent writes.
-- Historical validation is deliberately a separate reviewed step.
ALTER TABLE public.users
  ADD CONSTRAINT users_name_not_empty CHECK (length(btrim(full_name)) > 0) NOT VALID,
  ADD CONSTRAINT users_email_not_empty CHECK (length(btrim(email)) > 0) NOT VALID,
  ADD CONSTRAINT users_failed_count_positive CHECK (failed_login_count >= 0) NOT VALID;

-- This is not CONCURRENTLY: transaction + lock makes the guard and creation atomic.
-- Large tables need a separately reviewed concurrent-index deployment plan instead.
CREATE UNIQUE INDEX users_normalized_email_unique
  ON public.users USING btree (lower(btrim(email)));
COMMIT;
