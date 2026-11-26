-- PBI-047 additive migration. Run before deploying the API and web clients.
-- Preserve any existing unaccent installation, including Supabase extensions.
DO $migration$
DECLARE extension_schema text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('flowboard:0015_global_search'));
  IF pg_catalog.to_regclass('public.boards') IS NULL
    OR pg_catalog.to_regclass('public.board_members') IS NULL
    OR pg_catalog.to_regclass('public.workspace_members') IS NULL
    OR pg_catalog.to_regclass('public.lists') IS NULL
    OR pg_catalog.to_regclass('public.cards') IS NULL THEN
    RAISE EXCEPTION '0015_global_search requires the Board, List, Card, and membership schema';
  END IF;
  SELECT n.nspname INTO extension_schema
  FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
  WHERE e.extname='unaccent';
  IF extension_schema IS NULL THEN
    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
    SELECT n.nspname INTO extension_schema
    FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='unaccent';
  END IF;
  -- Explicit dictionary/function schema and fixed search_path; SECURITY INVOKER.
  -- Normalize stored NFD too. Lower after unaccent handles uppercase Vietnamese
  -- even on local clusters with C locale (where lower('Đ') can remain 'Đ').
  EXECUTE format(
    'CREATE OR REPLACE FUNCTION public.flowboard_search_normalize(text)
     RETURNS text LANGUAGE sql STABLE STRICT PARALLEL SAFE
     SET search_path = pg_catalog AS %L',
    format('SELECT pg_catalog.lower(%I.unaccent(%L::pg_catalog.regdictionary, normalize($1, NFC)))',
      extension_schema, format('%I.unaccent', extension_schema))
  );
END
$migration$;
