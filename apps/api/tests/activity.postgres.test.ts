import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createActivityRepository } from '../src/activities/activity.repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, activityLogs } from '../src/db/schema.js';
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

describe.skipIf(!disposableAvailable)('PBI-019 Activity Logs with real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let boardId: string;
  let cardId: string;
  const memberId = randomUUID();
  let memberToken: string;

  beforeAll(async () => {
    const { connectionString } = requireDisposableCardDatabase(process.env);
    pool = new pg.Pool({ connectionString });
    for (const table of [users, workspaces, boards, boardMembers, lists, cards, activityLogs]) {
      await createCurrentTable(pool, table);
    }

    const settings = config();
    const tokens = createTokens(settings, () => new Date());
    memberToken = (await tokens.issue(memberId)).accessToken;

    const authRepo = createRepository(pool);
    const activityRepo = createActivityRepository(pool);
    app = await buildApp({
      config: settings,
      repo: authRepo,
      activityRepo,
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
    await pool.query(`INSERT INTO lists (id, board_id, name, position) VALUES ($1, $2, 'To Do', 1)`, [listId, boardId]);
    await pool.query(`INSERT INTO cards (id, list_id, title, position) VALUES ($1, $2, 'Thiết kế UI đăng nhập', 'a0')`, [cardId, listId]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('lưu nhật ký vào bảng activity_logs và truy xuất theo thứ tự thời gian mới nhất', async () => {
    const activityRepo = createActivityRepository(pool);

    // 1. Tạo 2 hoạt động với thời gian khác nhau
    await activityRepo.createActivity({
      cardId,
      actorUserId: memberId,
      action: 'CARD_CREATED',
      description: "Member User đã tạo thẻ 'Thiết kế UI đăng nhập'",
      createdAt: new Date('2026-01-01T10:00:00Z'),
    });

    await activityRepo.createActivity({
      cardId,
      actorUserId: memberId,
      action: 'CARD_RENAMED',
      description: "Member User đã đổi tên thẻ từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'",
      createdAt: new Date('2026-01-01T10:15:00Z'),
    });

    // 2. Gọi API GET /api/cards/:cardId/activities
    const res = await app.inject({
      method: 'GET',
      url: `/api/cards/${cardId}/activities`,
      headers: { authorization: `Bearer ${memberToken}` },
    });

    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.data).toHaveLength(2);
    // Hoạt động lúc 10:15 phải xếp trước 10:00 (mới nhất ở trên cùng)
    expect(json.data[0].type).toBe('CARD_RENAMED');
    expect(json.data[1].type).toBe('CARD_CREATED');

    // 3. Cascade Delete: Xóa thẻ -> nhật ký hoạt động của thẻ tự động bị xóa sạch
    await pool.query('DELETE FROM cards WHERE id = $1', [cardId]);
    const remainingLogs = await pool.query('SELECT * FROM activity_logs WHERE card_id = $1', [cardId]);
    expect(remainingLogs.rows.length).toBe(0);
  });
});
