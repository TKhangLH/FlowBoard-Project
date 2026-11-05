import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createCommentPostgresRepository } from '../src/comments/comment.repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, cardComments } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { config } from './helpers.js';
import { requireDisposableCardDatabase } from './disposable-db-guard.js';
import { requireIsolatedDatabase } from '../src/db/safety.js';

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

function getTestDatabaseUrl(): string | null {
  try {
    return requireDisposableCardDatabase(process.env).connectionString;
  } catch {}
  try {
    return requireIsolatedDatabase(process.env, 'test');
  } catch {}
  return null;
}

const testDbUrl = getTestDatabaseUrl();

describe.skipIf(!testDbUrl)('PBI-018 Card Comments with real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let boardId: string;
  let cardId: string;
  const memberId = randomUUID();
  const workspaceId = randomUUID();
  const memberEmail = `member-${memberId}@flowboard.local`;
  let memberToken: string;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: testDbUrl! });
    for (const table of [users, workspaces, boards, boardMembers, lists, cards, cardComments]) {
      await createCurrentTable(pool, table);
    }

    const settings = config();
    const tokens = createTokens(settings, () => new Date());
    memberToken = (await tokens.issue(memberId)).accessToken;

    const authRepo = createRepository(pool);
    const commentRepo = createCommentPostgresRepository(pool);
    app = await buildApp({
      config: settings,
      repo: authRepo,
      commentRepo,
      passwords: { hash: async () => 'unused', verify: async () => false },
    });

    boardId = randomUUID();
    const listId = randomUUID();
    cardId = randomUUID();

    await pool.query('INSERT INTO users (id, full_name, email) VALUES ($1, $2, $3)', [memberId, 'Member User', memberEmail]);
    await pool.query('INSERT INTO workspaces (id, name, slug, owner_id) VALUES ($1, $2, $3, $4)',
      [workspaceId, 'Workspace', `ws-${workspaceId}`, memberId]);
    await pool.query(`INSERT INTO boards (id, workspace_id, name) VALUES ($1, $2, 'Board')`, [boardId, workspaceId]);
    await pool.query(`INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'Member')`, [boardId, memberId]);
    await pool.query(`INSERT INTO lists (id, board_id, title, position) VALUES ($1, $2, 'To Do', 1)`, [listId, boardId]);
    await pool.query(`INSERT INTO cards (id, list_id, title, position) VALUES ($1, $2, 'Card 1', 'a0')`, [cardId, listId]);
  });

  afterAll(async () => {
    await app?.close();
    try {
      await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
      await pool.query('DELETE FROM users WHERE id = $1', [memberId]);
    } finally {
      await pool.end();
    }
  });

  it('thêm bình luận, cập nhật và xác nhận quan hệ cascade delete trong PostgreSQL', async () => {
    // 1. Thêm bình luận
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${cardId}/comments`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: 'Bình luận thử nghiệm PostgreSQL thật' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data;
    expect(created.id).toBeDefined();
    expect(created.content).toBe('Bình luận thử nghiệm PostgreSQL thật');
    expect(created.isEdited).toBe(false);
    expect(created.author.initials).toBe('MU');

    // 2. Chỉnh sửa bình luận
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/comments/${created.id}`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: 'Bình luận đã được sửa' },
    });
    expect(updateRes.statusCode).toBe(200);
    const updated = updateRes.json().data;
    expect(updated.content).toBe('Bình luận đã được sửa');
    expect(updated.isEdited).toBe(true);

    // 3. Kiểm tra bản ghi trong bảng card_comments
    const dbRow = await pool.query(
      'SELECT content, updated_at > created_at AS is_edited FROM card_comments WHERE id = $1',
      [created.id],
    );
    expect(dbRow.rows.length).toBe(1);
    expect(dbRow.rows[0].content).toBe('Bình luận đã được sửa');
    expect(dbRow.rows[0].is_edited).toBe(true);

    // 4. Cascade delete: Xóa thẻ -> bình luận phải tự động bị xóa
    await pool.query('DELETE FROM cards WHERE id = $1', [cardId]);
    const remainingComments = await pool.query('SELECT * FROM card_comments WHERE id = $1', [created.id]);
    expect(remainingComments.rows.length).toBe(0);
  });
});
