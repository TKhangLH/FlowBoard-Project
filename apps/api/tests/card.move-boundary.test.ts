import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createCardPostgresRepository } from '../src/cards/card.repository.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

/** A behavioral SQL fake: enforces immediate unique(list_id, position) on every
 * write and transaction rollback. This is not a real PostgreSQL test. */
async function fixture(role: 'Member' | 'Observer' = 'Member') {
  const boardId = randomUUID();
  const listId = randomUUID();
  const otherListId = randomUUID();
  const foreignListId = randomUUID();
  const foreignBoardId = randomUUID();
  const user = fixtureUser(null);
  const lists = new Map<string, string>([[listId, boardId], [otherListId, boardId], [foreignListId, foreignBoardId]]);
  const cards = new Map<string, CardRecord<string>>();
  let snapshot: Map<string, CardRecord<string>>;
  let writes = 0;
  let failAtWrite = Infinity;
  let failCommit = false;
  const statements: string[] = [];
  let locked = false;
  function seed(title: string, position: string, parent: string = listId) {
    const card = { id: randomUUID(), title, listId: parent, position, createdAt: new Date(), updatedAt: new Date() };
    cards.set(card.id, card);
    return card.id;
  }
  function ordered(parent: string = listId) {
    return [...cards.values()].filter(card => card.listId === parent)
      .sort((a, b) => a.position < b.position ? -1 : a.position > b.position ? 1 : 0);
  }
  function write(id: string, parent: string, position: string) {
    if (!locked) throw new Error('Write without Board lock');
    if (++writes === failAtWrite) throw new Error('Synthetic write failure');
    const card = cards.get(id);
    if (!card) return [];
    if ([...cards.values()].some(other => other.id !== id && other.listId === parent && other.position === position)) {
      throw Object.assign(new Error('Duplicate position'), { code: '23505' });
    }
    const updated = { ...card, listId: parent, position, updatedAt: new Date() };
    cards.set(id, updated);
    return [updated];
  }
  const client = {
    async query(rawSql: string, params: unknown[] = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      statements.push(sql);
      if (sql === 'BEGIN') { snapshot = structuredClone(cards); locked = false; return { rows: [] }; }
      if (sql === 'COMMIT') {
        if (failCommit) throw new Error('Synthetic commit failure');
        return { rows: [] };
      }
      if (sql === 'ROLLBACK') {
        cards.clear();
        for (const [id, card] of snapshot) cards.set(id, card);
        return { rows: [] };
      }
      if (sql.startsWith('SELECT id FROM boards')) {
        locked = params[0] === boardId;
        return { rows: locked ? [{ id: boardId }] : [] };
      }
      if (sql.startsWith('SELECT id, list_id FROM cards')) {
        const card = cards.get(String(params[0]));
        return { rows: card ? [{ id: card.id, list_id: card.listId }] : [] };
      }
      if (sql.startsWith('SELECT id, board_id FROM lists')) {
        const parent = String(params[0]);
        return { rows: lists.has(parent) ? [{ id: parent, board_id: lists.get(parent) }] : [] };
      }
      if (sql.startsWith('SELECT user_id, board_id, role FROM board_members')) {
        return { rows: params[0] === user.id && params[1] === boardId
          ? [{ user_id: user.id, board_id: boardId, role }] : [] };
      }
      if (sql.startsWith('SELECT c.id, c.list_id AS "listId", c.title, c.position')) {
        if (!locked) throw new Error('Read before Board lock');
        const parent = String(params[1]);
        return { rows: lists.get(parent) === params[0] ? ordered(parent).map(card => ({ ...card })) : [] };
      }
      if (sql.startsWith('UPDATE cards SET position = $3')) {
        const [id, parent, position, board] = params.map(String);
        if (lists.get(parent) !== board || cards.get(id)?.listId !== parent) return { rows: [] };
        return { rows: write(id, parent, position).map(card => ({ id: card.id })) };
      }
      if (sql.startsWith('UPDATE cards SET list_id = $2')) {
        return { rows: write(String(params[0]), String(params[1]), String(params[2])) };
      }
      throw new Error(`Unexpected fixture SQL: ${sql}`);
    },
    release() {},
  };
  const pool = { connect: async () => client } as unknown as Pick<Pool, 'connect'>;
  const repository = createCardPostgresRepository(pool);
  const settings = config();
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const app = await buildApp({ config: settings, repo: authRepo,
    cardRepo: repository, cardAllocator: createFractionalCardKeyAllocator(),
    passwords: { hash: async () => 'unused', verify: async () => false } });
  apps.push(app);
  const session = await createTokens(settings, () => new Date()).issue(user.id);
  const move = (id: string, body: Record<string, unknown>) => app.inject({ method: 'PATCH',
    url: `/api/cards/${id}/move`, headers: { authorization: `Bearer ${session.accessToken}` }, payload: body });
  return { seed, ordered, move, cards, statements, listId, otherListId, foreignListId,
    get writes() { return writes; }, failOnWrite(value: number) { failAtWrite = value; },
    failOnCommit() { failCommit = true; } };
}

describe('PBI-012 move at fractional key boundaries (real repository, simulated SQL)', () => {
  it('moves B before A at a0 in the same list without transient duplicate keys', async () => {
    const f = await fixture();
    const a = f.seed('A', 'a0');
    const b = f.seed('B', 'a1');
    const response = await f.move(b, { targetListId: f.listId, prevKey: null, nextKey: 'a0' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ id: b, listId: f.listId, position: 'a0' });
    expect(f.ordered().map(card => card.id)).toEqual([b, a]);
    expect(f.ordered().map(card => card.position)).toEqual(['a0', 'a1']);
    expect(f.statements.at(-1)).toBe('COMMIT');
  });

  it('prepends from another list and preserves unrelated lists', async () => {
    const f = await fixture();
    const a = f.seed('A', 'a0');
    const b = f.seed('B', 'a1');
    const c = f.seed('C', 'a0', f.otherListId);
    const foreign = f.seed('Foreign', 'a0', f.foreignListId);
    const response = await f.move(c, { targetListId: f.listId, nextKey: 'a0' });
    expect(response.statusCode).toBe(200);
    expect(f.ordered().map(card => card.id)).toEqual([c, a, b]);
    expect(f.ordered(f.otherListId)).toEqual([]);
    expect(f.ordered(f.foreignListId).map(card => card.id)).toEqual([foreign]);
    expect(f.cards.size).toBe(4);
  });

  it('supports repeated prepends and ordinary middle, end, and empty-list moves afterwards', async () => {
    const f = await fixture();
    const a = f.seed('A', 'a0');
    const b = f.seed('B', 'a1');
    const c = f.seed('C', 'a2');
    for (const id of [c, b, a, c, b, a]) {
      const first = f.ordered().filter(card => card.id !== id)[0];
      expect((await f.move(id, { targetListId: f.listId, nextKey: first.position })).statusCode).toBe(200);
      expect(f.ordered()[0].id).toBe(id);
      expect(new Set(f.ordered().map(card => card.position)).size).toBe(3);
    }
    expect(f.ordered().map(card => card.id)).toEqual([a, b, c]);
    expect((await f.move(a, { targetListId: f.listId, prevKey: f.cards.get(c)!.position })).statusCode).toBe(200);
    expect(f.ordered().map(card => card.id)).toEqual([b, c, a]);
    expect((await f.move(a, { targetListId: f.listId,
      prevKey: f.cards.get(b)!.position, nextKey: f.cards.get(c)!.position })).statusCode).toBe(200);
    expect(f.ordered().map(card => card.id)).toEqual([b, a, c]);
    expect((await f.move(a, { targetListId: f.otherListId })).statusCode).toBe(200);
    expect(f.ordered(f.otherListId).map(card => card.id)).toEqual([a]);
    expect(f.cards.size).toBe(3);
  });

  it('rebalances only when needed and handles a gap with no representable key', async () => {
    const f = await fixture();
    const a = f.seed('A', 'a0');
    const b = f.seed('B', 'a00');
    const c = f.seed('C', 'a1', f.otherListId);
    expect((await f.move(c, { targetListId: f.listId, prevKey: 'a0', nextKey: 'a00' })).statusCode).toBe(200);
    expect(f.ordered().map(card => card.id)).toEqual([a, c, b]);
    expect(f.ordered().map(card => card.position)).toEqual(['a0', 'a1', 'a2']);
  });

  it('rejects stale neighbor keys instead of rebalancing at the wrong slot', async () => {
    const f = await fixture();
    f.seed('A', 'a0');
    const b = f.seed('B', 'a1');
    const before = structuredClone([...f.cards]);
    const response = await f.move(b, { targetListId: f.listId, prevKey: 'a0', nextKey: 'a00' });
    expect(response.statusCode).toBe(400);
    expect(f.writes).toBe(0);
    expect([...f.cards]).toEqual(before);
  });

  it.each([1, 2, 3, 4])('rolls back every position and membership when write %i fails', async failAt => {
    const f = await fixture();
    f.seed('A', 'a0');
    const b = f.seed('B', 'a1');
    const before = structuredClone([...f.cards]);
    f.failOnWrite(failAt);
    expect((await f.move(b, { targetListId: f.listId, nextKey: 'a0' })).statusCode).toBe(500);
    expect(f.writes).toBe(failAt);
    expect([...f.cards]).toEqual(before);
    expect(f.statements.at(-1)).toBe('ROLLBACK');
  });

  it('rolls back rebalancing and cross-list movement if commit fails', async () => {
    const f = await fixture();
    f.seed('A', 'a0');
    const b = f.seed('B', 'a0', f.otherListId);
    const before = structuredClone([...f.cards]);
    f.failOnCommit();
    expect((await f.move(b, { targetListId: f.listId, nextKey: 'a0' })).statusCode).toBe(500);
    expect(f.writes).toBeGreaterThan(0);
    expect([...f.cards]).toEqual(before);
    expect(f.statements.at(-1)).toBe('ROLLBACK');
  });

  it('does not rebalance for an Observer or a cross-board move', async () => {
    const observer = await fixture('Observer');
    observer.seed('A', 'a0');
    const b = observer.seed('B', 'a1');
    expect((await observer.move(b, { targetListId: observer.listId, nextKey: 'a0' })).statusCode).toBe(403);
    expect(observer.writes).toBe(0);
    const member = await fixture();
    const c = member.seed('C', 'a0');
    member.seed('Foreign', 'a0', member.foreignListId);
    expect((await member.move(c, { targetListId: member.foreignListId, nextKey: 'a0' })).statusCode).toBe(400);
    expect(member.writes).toBe(0);
  });
});
