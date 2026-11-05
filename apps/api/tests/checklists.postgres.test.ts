import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createChecklistPostgresRepository } from '../src/checklists/checklist.repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, checklists, checklistItems } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { config } from './helpers.js';
import { requireDisposableCardDatabase } from './disposable-db-guard.js';

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const dialect = new PgDialect();

async function createCurrentTable(pool: pg.Pool, table: PgTable) {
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
  await pool.query(`CREATE TABLE IF NOT EXISTS ${quote(meta.name)} (${definition.join(', ')})`);
  for (const index of meta.indexes) {
    const columns = index.config.columns.map(column => column instanceof SQL
      ? dialect.sqlToQuery(column).sql.replaceAll(`${quote(meta.name)}.`, '') : quote(('name' in column && column.name) || '')).join(', ');
    await pool.query(`CREATE ${index.config.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${quote(index.config.name!)} ON ${quote(meta.name)} (${columns})`);
  }
}

let disposableAvailable = false;
try {
  requireDisposableCardDatabase(process.env);
  disposableAvailable = true;
} catch {
  disposableAvailable = false;
}

describe.skipIf(!disposableAvailable)('PBI-015 Checklists with real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let boardId: string;
  let cardId: string;
  const memberId = randomUUID();
  let memberToken: string;

  beforeAll(async () => {
    const { connectionString } = requireDisposableCardDatabase(process.env);
    pool = new pg.Pool({ connectionString });
    for (const table of [users, workspaces, boards, boardMembers, lists, cards, checklists, checklistItems]) {
      await createCurrentTable(pool, table);
    }

    const settings = config();
    const tokens = createTokens(settings, () => new Date());
    memberToken = (await tokens.issue(memberId)).accessToken;

    const authRepo = createRepository(pool);
    const checklistRepo = createChecklistPostgresRepository(pool);
    app = await buildApp({
      config: settings,
      repo: authRepo,
      checklistRepo,
      passwords: { hash: async () => 'unused', verify: async () => false },
    });

    const workspaceId = randomUUID();
    boardId = randomUUID();
    const listId = randomUUID();
    cardId = randomUUID();

    await pool.query(`INSERT INTO users (id, full_name, email) VALUES ($1, 'Member User', 'member@flowboard.local')`, [memberId]);
    await pool.query(`INSERT INTO workspaces (id, name, slug, owner_id) VALUES ($1, 'Workspace', 'ws', $2)`, [workspaceId, memberId]);
    await pool.query(`INSERT INTO boards (id, workspace_id, name) VALUES ($1, $2, 'Board')`, [boardId, workspaceId]);
    await pool.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'Member')`, [boardId, memberId]);
    await pool.query(`INSERT INTO lists (id, board_id, title, position) VALUES ($1, $2, 'Todo', 0)`, [listId, boardId]);
    await pool.query(`INSERT INTO cards (id, list_id, title, position) VALUES ($1, $2, 'Card 1', 'a0')`, [cardId, listId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('thực hiện tạo checklist, thêm mục và cascade xóa trên PostgreSQL', async () => {
    // 1. Tạo checklist
    const ckRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${cardId}/checklists`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { title: 'Checklist DB Real' },
    });
    expect(ckRes.statusCode).toBe(201);
    const checklistId = ckRes.json().data.id;

    // 2. Thêm item
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/checklists/${checklistId}/items`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: 'Mục test DB' },
    });
    expect(itemRes.statusCode).toBe(201);
    const itemId = itemRes.json().data.item.id;

    // 3. Xóa checklist -> kiểm tra cascade xóa item
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/checklists/${checklistId}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    const checkItem = await pool.query('SELECT * FROM checklist_items WHERE id = $1', [itemId]);
    expect(checkItem.rows).toHaveLength(0);
  });
});
