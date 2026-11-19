import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import type pg from 'pg';
const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const dialect = new PgDialect();
/** Test-only DDL from current schema, not a migration/reconciliation claim.
 * Only auth User, Workspace, Board 008 and its membership; no List/Card DDL. */
export async function createCurrentTable(pool: pg.Pool, table: PgTable) {
  const meta = getTableConfig(table);
  const definition = meta.columns.map(column => `${quote(column.name)} ${column.getSQLType()}`
    + (column.default !== undefined ? ` DEFAULT ${column.default instanceof SQL ? dialect.sqlToQuery(column.default).sql : String(column.default)}` : '')
    + (column.notNull ? ' NOT NULL' : '') + (column.primary ? ' PRIMARY KEY' : ''));
  for (const pk of meta.primaryKeys) definition.push(`PRIMARY KEY (${pk.columns.map(column => quote(column.name)).join(', ')})`);
  for (const fk of meta.foreignKeys) {
    const reference = fk.reference();
    definition.push(`CONSTRAINT ${quote(fk.getName())} FOREIGN KEY (${reference.columns.map(column => quote(column.name)).join(', ')})`
      + ` REFERENCES ${quote(getTableName(reference.foreignTable))} (${reference.foreignColumns.map(column => quote(column.name)).join(', ')}) ON DELETE ${fk.onDelete ?? 'no action'}`);
  }
  for (const check of meta.checks) definition.push(`CONSTRAINT ${quote(check.name)} CHECK (${dialect.sqlToQuery(check.value).sql})`);
  await pool.query(`CREATE TABLE ${quote(meta.name)} (${definition.join(', ')})`);
  for (const index of meta.indexes) {
    const columns = index.config.columns.map(column => column instanceof SQL
      ? dialect.sqlToQuery(column).sql.replaceAll(`${quote(meta.name)}.`, '') : quote(('name' in column && column.name) || '')).join(', ');
    await pool.query(`CREATE ${index.config.unique ? 'UNIQUE ' : ''}INDEX ${quote(index.config.name!)} ON ${quote(meta.name)} (${columns})`);
  }
}
