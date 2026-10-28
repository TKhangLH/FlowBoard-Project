-- REVIEW DRAFT. Run only by the DBA on the intended database.
-- Aggregates only: never return account values, hashes or tokens.
BEGIN READ ONLY;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog, public;

SELECT current_database() AS database_name, current_user AS role,
       current_setting('search_path') AS inspection_search_path;

SELECT n.nspname AS schema_name, c.relname AS table_name,
       a.attname AS column_name, format_type(a.atttypid, a.atttypmod) AS data_type,
       a.attnotnull AS not_null, a.atthasdef AS has_default
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
WHERE n.nspname = 'public'
  AND c.relname IN ('users', 'login_attempts', 'refresh_tokens')
  AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY c.relname, a.attnum;

SELECT c.relname AS table_name, k.conname, k.contype, k.convalidated
FROM pg_catalog.pg_constraint k
JOIN pg_catalog.pg_class c ON c.oid = k.conrelid
WHERE k.conrelid IN (to_regclass('public.users'),
  to_regclass('public.login_attempts'), to_regclass('public.refresh_tokens'))
ORDER BY c.relname, k.conname;

SELECT c.relname AS table_name, ic.relname AS index_name,
       i.indisunique, i.indisvalid, i.indisready
FROM pg_catalog.pg_index i
JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
WHERE i.indrelid IN (to_regclass('public.users'),
  to_regclass('public.login_attempts'), to_regclass('public.refresh_tokens'))
ORDER BY c.relname, ic.relname;

-- Requires public.users.email/full_name to exist and be string-compatible.
-- A failure here is a STOP, not permission to change data/types.
SELECT count(*) FILTER (WHERE email IS NULL) AS null_email_rows,
       count(*) FILTER (WHERE email IS NOT NULL AND length(btrim(email)) = 0) AS empty_email_rows,
       count(*) FILTER (WHERE full_name IS NULL) AS null_name_rows,
       count(*) FILTER (WHERE full_name IS NOT NULL AND length(btrim(full_name)) = 0) AS empty_name_rows
FROM public.users;

SELECT count(*) AS duplicate_normalized_email_groups
FROM (
  SELECT 1 FROM public.users WHERE email IS NOT NULL
  GROUP BY lower(btrim(email)) HAVING count(*) > 1
) AS duplicate_groups;

DO $preflight$
DECLARE invalid_count bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.users'::regclass AND attname = 'failed_login_count'
      AND attnum > 0 AND NOT attisdropped) THEN
    EXECUTE 'SELECT count(*) FROM public.users WHERE failed_login_count IS NULL OR failed_login_count < 0'
      INTO invalid_count;
    RAISE NOTICE 'users invalid failed_login_count rows: %', invalid_count;
  ELSE
    RAISE NOTICE 'users.failed_login_count absent: additive migration will supply zero';
  END IF;
END;
$preflight$;

ROLLBACK;
