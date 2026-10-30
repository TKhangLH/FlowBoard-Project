-- REVIEW DRAFT: only after 02, or after confirming equivalent existing CHECK definitions.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
-- Keep concurrent DDL from replacing a definition after it has been inspected.
LOCK TABLE public.users IN SHARE UPDATE EXCLUSIVE MODE;

DO $data_guard$
DECLARE expected record;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    ('users_name_not_empty', 'lengthbtrimfull_name>0'),
    ('users_email_not_empty', 'lengthbtrimemail>0'),
    ('users_failed_count_positive', 'failed_login_count>=0')
  ) AS e(constraint_name, normalized_expression)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint k
      WHERE k.conrelid = 'public.users'::regclass AND k.conname = expected.constraint_name
        AND k.contype = 'c' AND NOT k.connoinherit
        AND replace(regexp_replace(pg_get_expr(k.conbin, k.conrelid),
          '[[:space:]()]', '', 'g'), '::text', '') = expected.normalized_expression) THEN
      RAISE EXCEPTION 'STOP: CHECK % definition differs or is absent; review without replacing it', expected.constraint_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index i
    WHERE i.indexrelid = to_regclass('public.users_normalized_email_unique')
      AND i.indrelid = 'public.users'::regclass
      AND i.indisunique AND i.indisvalid AND i.indisready AND i.indnkeyatts = 1
      AND i.indpred IS NULL
      AND replace(regexp_replace(pg_get_expr(i.indexprs, i.indrelid),
        '[[:space:]()]', '', 'g'), '::text', '') = 'lowerbtrimemail') THEN
    RAISE EXCEPTION 'STOP: expected valid normalized email unique index from phase 02';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users
    WHERE full_name IS NULL OR email IS NULL OR failed_login_count IS NULL
      OR length(btrim(full_name)) = 0 OR length(btrim(email)) = 0 OR failed_login_count < 0) THEN
    RAISE EXCEPTION 'STOP: user data violates expected checks; no automatic remediation';
  END IF;
END;
$data_guard$;

ALTER TABLE public.users VALIDATE CONSTRAINT users_name_not_empty;
ALTER TABLE public.users VALIDATE CONSTRAINT users_email_not_empty;
ALTER TABLE public.users VALIDATE CONSTRAINT users_failed_count_positive;
COMMIT;
