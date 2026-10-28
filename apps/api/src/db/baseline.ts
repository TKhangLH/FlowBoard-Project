import type { PoolClient } from 'pg';

// Catalog only: no application rows, credentials or raw errors leave this module.
// Exact signatures deliberately reject extensions/custom policies/triggers until reviewed.
export async function baselineShape(client: PoolClient) {
  const relations = (await client.query(`SELECT c.relname AS name, c.relkind AS kind,
    c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname`)).rows;
  const columns = (await client.query(`SELECT c.relname AS relation, a.attname AS name,
    format_type(a.atttypid,a.atttypmod) AS type, a.attnotnull AS not_null,
    pg_get_expr(d.adbin,d.adrelid) AS default_expression,
    a.attidentity AS identity, a.attgenerated AS generated,
    co.collname AS collation
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    LEFT JOIN pg_collation co ON co.oid=a.attcollation
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
      AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attname`)).rows;
  const constraints = (await client.query(`SELECT c.relname AS relation, k.conname AS name,
    pg_get_constraintdef(k.oid) AS definition, k.convalidated AS validated
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname,k.conname`)).rows;
  const indexes = (await client.query(`SELECT c.relname AS name, pg_get_indexdef(i.indexrelid) AS definition,
    i.indisvalid AS valid, i.indisready AS ready FROM pg_index i
    JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname`)).rows;
  const extras = (await client.query(`SELECT 'function' AS kind, p.proname AS name
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    UNION ALL SELECT 'trigger', t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal
    UNION ALL SELECT 'policy', policyname FROM pg_policies WHERE schemaname='public'
    UNION ALL SELECT 'event_trigger', evtname FROM pg_event_trigger
    UNION ALL SELECT 'schema', nspname FROM pg_namespace
      WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public','drizzle','information_schema')
    UNION ALL SELECT 'type', t.typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname='public' AND t.typtype IN ('d','e')
    ORDER BY kind,name`)).rows;
  return { relations, columns, constraints, indexes, extras };
}
