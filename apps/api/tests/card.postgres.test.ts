import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { SQL, getTableName } from 'drizzle-orm';
import { getTableConfig, PgDialect, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { users, workspaces, boards, boardMembers, lists, cards } from '../src/db/schema.js';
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

describe('PBI-011 Card creation with real PostgreSQL (disposable launcher)', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let workspaceId: string;
  let boardId: string;
  const adminId = randomUUID();
  const memberId = randomUUID();
  const observerId = randomUUID();
  const tokens = new Map<string, string>();
  const settings = config();
  const now = () => new Date();

  beforeAll(async () => {
    const guarded = requireDisposableCardDatabase(process.env);
    pool = new pg.Pool({
      connectionString: guarded.connectionString,
      ssl: false,
      max: 15,
      connectionTimeoutMillis: 3000,
      options: '-c statement_timeout=10000 -c lock_timeout=5000',
    });

    const marker = (await pool.query('SELECT run_id FROM pbi011_disposable_marker')).rows;
    expect(marker).toEqual([{ run_id: guarded.runId }]);

    // Create all required schema tables in dependency order
    for (const table of [users, workspaces, boards, boardMembers, lists, cards]) {
      await createCurrentTable(pool, table);
    }

    // Seed test users
    for (const [id, email] of [
      [adminId, 'admin@example.com'],
      [memberId, 'member@example.com'],
      [observerId, 'observer@example.com'],
    ]) {
      await pool.query(
        'INSERT INTO users (id, full_name, email, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
        [id, `User ${id.slice(0, 8)}`, email],
      );
      const token = await createTokens(settings, now).issue(id);
      tokens.set(id, token.accessToken);
    }

    // Seed workspace and board
    workspaceId = randomUUID();
    await pool.query(
      'INSERT INTO workspaces (id, name, slug, owner_id, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
      [workspaceId, 'Engineering Workspace', `eng-${workspaceId.slice(0, 8)}`, adminId],
    );

    boardId = randomUUID();
    await pool.query(
      'INSERT INTO boards (id, workspace_id, name, created_at, updated_at) VALUES ($1, $2, $3, NOW(), NOW())',
      [boardId, workspaceId, 'Sprint 1 Board'],
    );

    // Seed board memberships
    await pool.query(
      `INSERT INTO board_members (board_id, user_id, role, created_at) VALUES
       ($1, $2, 'Admin', NOW()),
       ($1, $3, 'Member', NOW()),
       ($1, $4, 'Observer', NOW())`,
      [boardId, adminId, memberId, observerId],
    );

    const cardRepo = createCardPostgresRepository(pool);
    const cardAllocator = createFractionalCardKeyAllocator();
    app = await buildApp({
      config: settings,
      repo: createRepository(pool),
      cardRepo,
      cardAllocator,
      now,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  async function createTestList(title: string): Promise<string> {
    const listId = randomUUID();
    await pool.query(
      'INSERT INTO lists (id, board_id, title, position, created_at, updated_at) VALUES ($1, $2, $3, 0, NOW(), NOW())',
      [listId, boardId, title],
    );
    return listId;
  }

  function postCard(listId: string, title: string, userId = memberId) {
    return app.inject({
      method: 'POST',
      url: `/api/boards/${boardId}/lists/${listId}/cards`,
      headers: { authorization: `Bearer ${tokens.get(userId)}` },
      payload: { title },
    });
  }

  it('applies the additive due_date migration before card creation', async () => {
    await pool.query('ALTER TABLE cards DROP COLUMN due_date');
    const migration = await readFile(new URL('../drizzle/0004_card_due_date.sql', import.meta.url), 'utf8');
    await pool.query(migration);

    const column = await pool.query(
      `SELECT data_type FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'cards' AND column_name = 'due_date'`,
    );
    expect(column.rows).toEqual([{ data_type: 'timestamp with time zone' }]);

    const listId = await createTestList('Due Date Migration');
    const response = await postCard(listId, 'Card after schema migration');
    expect(response.statusCode).toBe(201);
    expect(response.json().data.dueDate).toBeNull();
  });

  it('Scenario 1: commits valid transaction and rolls back entirely on mid-failure', async () => {
    const listId = await createTestList('Transaction Test List');

    // 1. Valid card creation commits to PostgreSQL
    const res = await postCard(listId, 'Valid Card');
    expect(res.statusCode).toBe(201);
    const cardId = res.json().data.id;

    const row = (await pool.query('SELECT id, title, position FROM cards WHERE id = $1', [cardId])).rows[0];
    expect(row).toBeDefined();
    expect(row.title).toBe('Valid Card');
    expect(row.position).toBe('a0');

    // 2. Mid-failure rollback in transaction: no partial write leaked
    const cardRepo = createCardPostgresRepository(pool);
    await expect(
      cardRepo.transaction(async tx => {
        await tx.lockBoard(boardId);
        await tx.insertCard({ boardId, listId, title: 'Rollback Candidate', position: 'a1' });
        throw new Error('Simulated failure before commit');
      }),
    ).rejects.toThrow('Simulated failure before commit');

    const check = await pool.query('SELECT * FROM cards WHERE title = $1', ['Rollback Candidate']);
    expect(check.rows).toHaveLength(0);
  });

  it('Scenario 2: creates card in empty list ("a0") and appends strictly after in nonempty list', async () => {
    const listId = await createTestList('Inbox');

    // First card in empty column -> "a0"
    const firstRes = await postCard(listId, 'Thẻ đầu tiên');
    expect(firstRes.statusCode).toBe(201);
    expect(firstRes.json().data.position).toBe('a0');

    // Second card in nonempty column -> "a1"
    const secondRes = await postCard(listId, 'Thẻ thứ hai');
    expect(secondRes.statusCode).toBe(201);
    expect(secondRes.json().data.position).toBe('a1');

    // Third card -> "a2"
    const thirdRes = await postCard(listId, 'Thẻ thứ ba');
    expect(thirdRes.statusCode).toBe(201);
    expect(thirdRes.json().data.position).toBe('a2');

    // Verify ordering in PostgreSQL matches COLLATE "C" lexicographical order
    const dbRows = (
      await pool.query('SELECT position, title FROM cards WHERE list_id = $1 ORDER BY position COLLATE "C" ASC', [listId])
    ).rows;
    expect(dbRows.map(r => r.position)).toEqual(['a0', 'a1', 'a2']);
    expect(dbRows.map(r => r.title)).toEqual(['Thẻ đầu tiên', 'Thẻ thứ hai', 'Thẻ thứ ba']);
  });

  it('Scenario 3: handles concurrent creations safely without collisions or reordering', async () => {
    const listId = await createTestList('Concurrent Column');
    const titles = Array.from({ length: 10 }, (_, i) => `Concurrent Card ${i + 1}`);

    const responses = await Promise.all(titles.map(title => postCard(listId, title)));
    for (const r of responses) {
      expect(r.statusCode).toBe(201);
    }

    const dbRows = (
      await pool.query('SELECT position, title FROM cards WHERE list_id = $1 ORDER BY position COLLATE "C" ASC', [listId])
    ).rows;
    expect(dbRows).toHaveLength(10);

    // All positions are strictly unique
    const positions = dbRows.map(r => r.position);
    expect(new Set(positions).size).toBe(10);

    // Lexicographical order in DB is strictly increasing
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i - 1] < positions[i]).toBe(true);
    }
  });

  it('Scenario 4: enforces CARD_MAX_LIMIT (500) and blocks concurrent overflow', async () => {
    const listId = await createTestList('Limit Test Column');

    // Seed 499 valid fractional indexed cards
    const allocator = createFractionalCardKeyAllocator();
    let currentKey: string | null = null;
    const values: string[] = [];
    const params: unknown[] = [listId];
    for (let i = 0; i < 499; i++) {
      currentKey = await allocator.allocateAfter(currentKey);
      values.push(`(gen_random_uuid(), $1, 'Card ${i}', '${currentKey}', NOW(), NOW())`);
    }
    await pool.query(
      `INSERT INTO cards (id, list_id, title, position, created_at, updated_at) VALUES ${values.join(', ')}`,
      params,
    );

    // Card 500 should succeed
    const res500 = await postCard(listId, 'Thẻ thứ 500');
    expect(res500.statusCode).toBe(201);

    // Card 501 should be rejected with 409
    const res501 = await postCard(listId, 'Thẻ thứ 501');
    expect(res501.statusCode).toBe(409);
    expect(res501.json().error.message).toBe('Danh sách đã đạt số lượng thẻ tối đa');

    // Concurrent attempts when at limit all get rejected
    const concurrentAttempts = await Promise.all([
      postCard(listId, 'Overflow A'),
      postCard(listId, 'Overflow B'),
      postCard(listId, 'Overflow C'),
    ]);
    for (const r of concurrentAttempts) {
      expect(r.statusCode).toBe(409);
      expect(r.json().error.message).toBe('Danh sách đã đạt số lượng thẻ tối đa');
    }

    const countRes = (await pool.query('SELECT count(*)::int AS count FROM cards WHERE list_id = $1', [listId])).rows[0];
    expect(countRes.count).toBe(500);
  });

  it('Scenario 5: rejects creation when permission is revoked (downgraded to Observer or removed)', async () => {
    const listId = await createTestList('Revocation Column');

    // 1. Observer gets 403
    const observerRes = await postCard(listId, 'Observer Card', observerId);
    expect(observerRes.statusCode).toBe(403);
    expect(observerRes.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');

    // 2. Member demoted to Observer immediately fails on next write
    await pool.query("UPDATE board_members SET role = 'Observer' WHERE board_id = $1 AND user_id = $2", [boardId, memberId]);
    const demotedRes = await postCard(listId, 'Demoted Card', memberId);
    expect(demotedRes.statusCode).toBe(403);

    // 3. Member completely removed from board
    await pool.query('DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, memberId]);
    const removedRes = await postCard(listId, 'Removed Card', memberId);
    expect(removedRes.statusCode).toBe(403);

    // Restore member role for other tests
    await pool.query("INSERT INTO board_members (board_id, user_id, role, created_at) VALUES ($1, $2, 'Member', NOW())", [boardId, memberId]);
  });

  it('Scenario 6: race condition with list deletion - fails safely without orphan cards', async () => {
    const listId = await createTestList('Deletion Race Column');

    // Create one card first
    const initRes = await postCard(listId, 'Initial Card');
    expect(initRes.statusCode).toBe(201);

    // Delete the list from DB (simulating PBI-010 List deletion)
    await pool.query('DELETE FROM lists WHERE id = $1', [listId]);

    // Attempt to create card into deleted list must fail with 404 (or safe error), not crash
    const attemptRes = await postCard(listId, 'Orphan Candidate');
    expect(attemptRes.statusCode).toBe(404);
    expect(attemptRes.json().error.message).toBe('Không tìm thấy danh sách.');

    // Cascade check: no cards exist for the deleted list
    const remainingCards = await pool.query('SELECT * FROM cards WHERE list_id = $1', [listId]);
    expect(remainingCards.rows).toHaveLength(0);
  });
});
