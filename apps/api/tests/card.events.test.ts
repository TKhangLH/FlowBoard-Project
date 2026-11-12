import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCardEventHub } from '../src/realtime/card-events.js';
import { createCardService } from '../src/cards/card.service.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { realtimeFixture } from './realtime.fixture.js';

const fixtures: Awaited<ReturnType<typeof realtimeFixture>>[] = [];
async function fixture() {
  const ctx = await realtimeFixture();
  fixtures.push(ctx);
  return ctx;
}
afterEach(async () => { await Promise.all(fixtures.splice(0).map(ctx => ctx.app.close())); });

describe('due-date notifications after commit', () => {
  it('does not publish before the transaction resolves, then uses authoritative board and persisted dates', async () => {
    const ctx = await fixture();
    let finish!: () => void;
    ctx.commit.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    const listener = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.boardId, listener);
    const response = ctx.patch('2026-12-04T07:30:00+07:00');
    // inject is lazy: start it explicitly before waiting for the commit gate.
    const running = response.then(value => value);
    try {
      await expect.poll(() => ctx.commit.mock.calls.length).toBe(1);
      expect(listener).not.toHaveBeenCalled();
      expect(ctx.saved().dueDate).toBeNull();
    } finally { finish(); }
    expect((await running).statusCode).toBe(200);
    expect(listener).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      eventId: expect.any(String), boardId: ctx.boardId, cardId: ctx.cardId,
      dueDate: '2026-12-04T00:30:00.000Z', updatedAt: ctx.saved().updatedAt.toISOString(),
    }));
  });

  it.each(['commit', 'database'] as const)('does not publish when %s fails', async failure => {
    const ctx = await fixture();
    const listener = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.boardId, listener);
    if (failure === 'commit') ctx.commit.mockRejectedValueOnce(new Error('Synthetic commit failure'));
    else vi.mocked(ctx.tx.updateDueDate!).mockRejectedValueOnce(new Error('Synthetic DB failure'));
    expect((await ctx.patch(null)).statusCode).toBeGreaterThanOrEqual(500);
    expect(listener).not.toHaveBeenCalled();
    expect(ctx.saved().dueDate).toBeNull();
  });

  it('isolates sync and async listener errors and keeps the PATCH contract', async () => {
    const ctx = await fixture();
    ctx.app.cardEvents.subscribe(ctx.boardId, () => { throw new Error('Synthetic listener failure'); });
    ctx.app.cardEvents.subscribe(ctx.boardId, async () => { throw new Error('Synthetic async failure'); });
    const good = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.boardId, good);
    const result = await ctx.patch('2026-12-05T00:00:00Z');
    expect(result.statusCode).toBe(200);
    expect(result.json().data).toMatchObject({ id: ctx.cardId, dueDate: '2026-12-05T00:00:00.000Z' });
    expect(Object.keys(result.json().data).sort()).toEqual([
      'createdAt', 'dueDate', 'id', 'isOverdue', 'listId', 'position', 'title', 'updatedAt',
    ]);
    expect(good).toHaveBeenCalledOnce();
    expect(ctx.saved().dueDate).toEqual(new Date('2026-12-05T00:00:00Z'));
  });

  it('does not notify for invalid body, missing auth, outsiders or Observer updates', async () => {
    const ctx = await fixture();
    const listener = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.boardId, listener);
    expect((await ctx.patch('invalid')).statusCode).toBe(400);
    expect((await ctx.patch(null, { boardId: ctx.otherBoardId })).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'PATCH', url: `/api/cards/${ctx.cardId}/due-date`, payload: { dueDate: null } })).statusCode).toBe(401);
    ctx.roles.delete(ctx.boardId);
    expect((await ctx.patch(null)).statusCode).toBe(403);
    ctx.roles.set(ctx.boardId, 'Observer');
    expect((await ctx.patch(null)).statusCode).toBe(403);
    expect(listener).not.toHaveBeenCalled();
    expect(ctx.tx.updateDueDate).not.toHaveBeenCalled();
  });

  it('isolates boards and app instances and makes unsubscribe idempotent', async () => {
    const ctx = await fixture();
    const other = await fixture();
    const crossBoard = vi.fn();
    const crossApp = vi.fn();
    const removed = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.otherBoardId, crossBoard);
    other.app.cardEvents.subscribe(ctx.boardId, crossApp);
    const unsubscribe = ctx.app.cardEvents.subscribe(ctx.boardId, removed);
    unsubscribe();
    const current = vi.fn();
    ctx.app.cardEvents.subscribe(ctx.boardId, current);
    unsubscribe();
    await ctx.patch(null);
    expect(current).toHaveBeenCalledOnce();
    expect(removed).not.toHaveBeenCalled();
    expect(crossBoard).not.toHaveBeenCalled();
    expect(crossApp).not.toHaveBeenCalled();
  });
});

describe('PostgreSQL repository commit boundary with a synthetic SQL client', () => {
  it.each([false, true])('awaits actual COMMIT query; failure=%s', async failCommit => {
    const boardId = randomUUID(), listId = randomUUID(), cardId = randomUUID(), userId = randomUUID();
    let finish!: () => void;
    const gate = new Promise<void>(resolve => { finish = resolve; });
    const statements: string[] = [];
    const query = vi.fn(async (sql: string) => {
      statements.push(sql);
      if (sql === 'COMMIT') { await gate; if (failCommit) throw new Error('Synthetic commit failure'); }
      if (sql.includes('FROM cards WHERE')) return { rows: [{ id: cardId, list_id: listId }] };
      if (sql.includes('FROM lists WHERE')) return { rows: [{ id: listId, board_id: boardId }] };
      if (sql.includes('FROM boards')) return { rows: [{ id: boardId }] };
      if (sql.includes('FROM board_members')) return { rows: [{ user_id: userId, board_id: boardId, role: 'Member' }] };
      if (sql.includes('UPDATE cards')) return { rows: [{
        id: cardId, listId, title: 'Synthetic card', position: 'a0', dueDate: null,
        createdAt: new Date('2026-11-12T00:00:00Z'), updatedAt: new Date('2026-11-12T00:01:00Z'),
      }] };
      return { rows: [] };
    });
    const release = vi.fn();
    const pool = { connect: async () => ({ query, release }) } as unknown as Pick<Pool, 'connect'>;
    const events = createCardEventHub();
    const listener = vi.fn();
    events.subscribe(boardId, listener);
    const publish = vi.fn(() => { throw new Error('Synthetic publisher failure'); });
    const service = createCardService(createCardPostgresRepository(pool), createFractionalCardKeyAllocator(), {
      publish: input => { events.publish(input); publish(); },
    });
    const running = service.updateDueDate({ userId }, cardId, null);
    const settled = running.then(value => ({ value }), error => ({ error }));
    try {
      await expect.poll(() => statements.includes('COMMIT')).toBe(true);
      expect(listener).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();
    } finally { finish(); }
    const result = await settled;
    if (failCommit) {
      expect(result).toHaveProperty('error');
      expect(statements).toContain('ROLLBACK');
      expect(listener).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
    } else {
      expect(result).toHaveProperty('value.id', cardId);
      expect(listener).toHaveBeenCalledOnce();
      expect(publish).toHaveBeenCalledOnce();
    }
    expect(release).toHaveBeenCalledOnce();
  });
});
