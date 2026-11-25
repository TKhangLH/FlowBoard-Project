import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import { createBoardOperationsRepository } from '../../src/authorization/operations.repository.js';
import { createTokens } from '../../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from '../helpers.js';

describe('Table View preferences API', () => {
  const board = randomUUID();
  const otherBoard = randomUUID();
  const owner = fixtureUser(null);
  const observer = fixtureUser(null);
  const outsider = fixtureUser(null);
  const settings = config();
  const tokens = createTokens(settings, () => new Date());
  const url = (boardId: string = board) => `/api/boards/${boardId}/table-view/preferences`;
  const saved = new Map<string, string[]>();
  let failSave = false;
  let app: Awaited<ReturnType<typeof buildApp>>;
  // Scripted pg transport exercises the production transaction, SQL parameters and HTTP path.
  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.startsWith('SELECT id, name FROM boards')) {
      const id = params[0];
      return { rows: id === board || id === otherBoard ? [{ id, name: 'Fixture Board' }] : [] };
    }
    if (sql.includes('FROM board_members')) {
      const [user_id, board_id] = params;
      const role = user_id === owner.id ? 'Admin' : user_id === observer.id && board_id === board ? 'Observer' : null;
      return { rows: role ? [{ user_id, board_id, role }] : [] };
    }
    if (sql.includes('FROM user_board_view_configs') && sql.includes("view_type_id = 'table'")) {
      expect(sql).toContain('WHERE board_id = $1 AND user_id = $2');
      const hiddenColumns = saved.get(params.slice(0, 2).join('/'));
      return { rows: hiddenColumns ? [{ hiddenColumns }] : [] };
    }
    if (sql.startsWith('INSERT INTO user_board_view_configs') && sql.includes("'table'")) {
      expect(sql).toContain("ON CONFLICT (user_id, board_id, view_type_id) DO UPDATE");
      if (failSave) throw new Error('Synthetic write failure');
      const hiddenColumns = params[2] as string[];
      saved.set(params.slice(0, 2).join('/'), hiddenColumns);
      return { rows: [{ hiddenColumns }] };
    }
    throw new Error('Unexpected query');
  });

  beforeEach(async () => {
    query.mockClear();
    saved.clear();
    failSave = false;
    const repo = new MemoryRepository();
    for (const user of [owner, observer, outsider]) repo.users.set(user.id, user);
    const pool = { connect: async () => ({ query, release() {} }) };
    app = await buildApp({
      config: settings,
      repo,
      boardOperationsRepo: createBoardOperationsRepository(pool as unknown as Pick<Pool, 'connect'>),
      passwords: { hash: async () => 'synthetic', verify: async () => false },
    });
  });
  afterEach(async () => { await app?.close(); });

  async function request(user: typeof owner, method: 'GET' | 'PUT', boardId: string = board, payload?: object) {
    const { accessToken } = await tokens.issue(user.id);
    return app.inject({ method, url: url(boardId), headers: { authorization: `Bearer ${accessToken}` }, payload });
  }

  it('reads defaults, saves, isolates both keys, and resets with an empty array', async () => {
    const initial = await request(owner, 'GET', board.toUpperCase());
    expect(initial.statusCode).toBe(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.json()).toEqual({ data: { hiddenColumns: [] } });

    const update = { hiddenColumns: ['assignees', 'description'] };
    const response = await request(owner, 'PUT', board, update);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: update });
    expect((await request(owner, 'GET')).json()).toEqual({ data: update });
    expect((await request(owner, 'GET', otherBoard)).json()).toEqual({ data: { hiddenColumns: [] } });
    expect((await request(observer, 'GET')).json()).toEqual({ data: { hiddenColumns: [] } });
    expect((await request(observer, 'PUT', board, { hiddenColumns: ['dueDate'] })).statusCode).toBe(200);
    expect((await request(owner, 'PUT', board, { hiddenColumns: [] })).statusCode).toBe(200);
    expect((await request(owner, 'GET')).json()).toEqual({ data: { hiddenColumns: [] } });
    expect((await request(observer, 'GET')).json()).toEqual({ data: { hiddenColumns: ['dueDate'] } });
  });

  it('rejects unknown, required, or repeated columns and preserves the previous selection', async () => {
    const update = { hiddenColumns: ['dueDate'] };
    await request(owner, 'PUT', board, update);
    for (const hiddenColumns of [['unknown'], ['title'], ['dueDate', 'dueDate']]) {
      expect((await request(owner, 'PUT', board, { hiddenColumns })).statusCode).toBe(400);
    }
    expect((await request(owner, 'PUT', board, { ...update, userId: observer.id })).statusCode).toBe(400);
    expect((await request(owner, 'GET')).json()).toEqual({ data: update });
  });

  it('requires authentication and live board access before reading or writing preferences', async () => {
    expect((await app.inject({ url: url() })).statusCode).toBe(401);
    expect((await request(outsider, 'GET')).statusCode).toBe(403);
    expect((await request(outsider, 'PUT', board, { hiddenColumns: [] })).statusCode).toBe(403);
    expect((await request(owner, 'GET', randomUUID())).statusCode).toBe(404);
    // Bảng table_view_preferences đã bị drop; tất cả truy vấn preferences nay dùng user_board_view_configs.
    // Đảm bảo các route authn/authz-failed không chạm đến storage.
    expect(query.mock.calls.some(([sql]) => sql.includes('user_board_view_configs'))).toBe(false);
  });

  it('rolls back a failed save and keeps the last saved selection', async () => {
    const update = { hiddenColumns: ['dueDate'] };
    await request(owner, 'PUT', board, update);
    failSave = true;
    expect((await request(owner, 'PUT', board, { hiddenColumns: [] })).statusCode).toBe(503);
    expect(query.mock.lastCall?.[0]).toBe('ROLLBACK');
    expect((await request(owner, 'GET')).json()).toEqual({ data: update });
  });
});
