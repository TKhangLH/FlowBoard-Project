import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createCardAssigneePostgresRepository } from '../src/cards/card.assignees.repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, cardAssignees } from '../src/db/schema.js';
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

describe.skipIf(!disposableAvailable)('PBI-016 Card Assignees with real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let boardId: string;
  let cardId: string;
  const adminId = randomUUID();
  const memberId = randomUUID();
  const externalUserId = randomUUID();
  let adminToken: string;

  beforeAll(async () => {
    const { connectionString } = requireDisposableCardDatabase(process.env);
    pool = new pg.Pool({ connectionString });
    for (const table of [users, workspaces, boards, boardMembers, lists, cards, cardAssignees]) {
      await createCurrentTable(pool, table);
    }

    const settings = config();
    const tokens = createTokens(settings, () => new Date());
    adminToken = (await tokens.issue(adminId)).accessToken;

    const authRepo = createRepository(pool);
    const cardAssigneeRepo = createCardAssigneePostgresRepository(pool);
    app = await buildApp({
      config: settings,
      repo: authRepo,
      cardAssigneeRepo,
      passwords: { hash: async () => 'unused', verify: async () => false },
    });

    // Seed test data
    const workspaceId = randomUUID();
    boardId = randomUUID();
    const listId = randomUUID();
    cardId = randomUUID();

    await pool.query(`INSERT INTO users (id, full_name, email) VALUES ($1, 'Admin', 'admin@flowboard.local')`, [adminId]);
    await pool.query(`INSERT INTO users (id, full_name, email) VALUES ($1, 'Member', 'member@flowboard.local')`, [memberId]);
    await pool.query(`INSERT INTO users (id, full_name, email) VALUES ($1, 'External', 'ext@flowboard.local')`, [externalUserId]);

    await pool.query(`INSERT INTO workspaces (id, name, slug, owner_id) VALUES ($1, 'Workspace', 'ws', $2)`, [workspaceId, adminId]);
    await pool.query(`INSERT INTO boards (id, workspace_id, name) VALUES ($1, $2, 'Board')`, [boardId, workspaceId]);
    await pool.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'Admin')`, [boardId, adminId]);
    await pool.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'Member')`, [boardId, memberId]);

    await pool.query(`INSERT INTO lists (id, board_id, title, position) VALUES ($1, $2, 'Todo', 0)`, [listId, boardId]);
    await pool.query(`INSERT INTO cards (id, list_id, title, position) VALUES ($1, $2, 'Task', 'a0')`, [cardId, listId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('gán và bỏ gán thành viên trên cơ sở dữ liệu PostgreSQL thực', async () => {
    // 1. Assign member
    const assignRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${cardId}/assignees`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { userIds: [memberId] },
    });
    expect(assignRes.statusCode).toBe(200);

    // 2. Cascade test: remove member from board, should cascade remove from card_assignees
    await pool.query(`DELETE FROM board_members WHERE board_id = $1 AND user_id = $2`, [boardId, memberId]);
    const checkDb = await pool.query(`SELECT * FROM card_assignees WHERE card_id = $1 AND user_id = $2`, [cardId, memberId]);
    expect(checkDb.rows).toHaveLength(0);
  });
});
