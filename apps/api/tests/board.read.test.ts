import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createBoardOperationsRepository } from '../src/authorization/operations.repository.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardMoveRepository, CardMoveTransaction, CardRecord } from '../src/cards/card.contracts.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

interface SeedBoard {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  createdAt: Date;
}

interface SeedList {
  id: string;
  boardId: string;
  title: string;
  position: number;
  createdAt: Date;
}

function createStatefulTestPool() {
  const boards = new Map<string, SeedBoard>();
  const members = new Map<string, { boardId: string; userId: string; role: BoardRole }>();
  const lists = new Map<string, SeedList>();
  const cards = new Map<string, CardRecord<string>>();
  const sqlCalls: Array<{ sql: string; params: readonly unknown[] }> = [];

  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    sqlCalls.push({ sql: sql.trim(), params });
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
      return { rows: [] };
    }

    if (normalized === 'SELECT id, name FROM boards WHERE id = $1 FOR UPDATE') {
      const board = boards.get(String(params[0]));
      return { rows: board ? [{ id: board.id, name: board.name }] : [] };
    }

    if (normalized.startsWith('SELECT user_id, board_id, role FROM board_members')) {
      const userId = String(params[0]);
      const boardId = String(params[1]);
      const member = members.get(`${boardId}:${userId}`);
      return {
        rows: member
          ? [{ user_id: member.userId, board_id: member.boardId, role: member.role }]
          : [],
      };
    }

    if (normalized.startsWith('SELECT id, workspace_id AS "workspaceId", name, description, created_at AS "createdAt" FROM boards')) {
      const board = boards.get(String(params[0]));
      return {
        rows: board
          ? [{
              id: board.id,
              workspaceId: board.workspaceId,
              name: board.name,
              description: board.description,
              createdAt: board.createdAt,
            }]
          : [],
      };
    }

    if (normalized.startsWith("SELECT to_regclass('public.lists')")) {
      return { rows: [{ lists_table: 'lists', cards_table: 'cards' }] };
    }

    if (normalized.startsWith('SELECT id, title, position FROM lists WHERE board_id = $1')) {
      const boardId = String(params[0]);
      // Intentionally return in insertion order so repository sorting is exercised
      const rows = [...lists.values()]
        .filter(item => item.boardId === boardId)
        .map(item => ({ id: item.id, title: item.title, position: item.position }));
      return { rows };
    }

    if (normalized.startsWith('SELECT c.id, c.list_id AS "listId", c.title, c.position FROM cards c INNER JOIN lists l')) {
      const boardId = String(params[0]);
      const boardListIds = new Set(
        [...lists.values()].filter(item => item.boardId === boardId).map(item => item.id),
      );
      // Intentionally return in insertion order so Fractional Indexing sort is exercised
      const rows = [...cards.values()]
        .filter(card => boardListIds.has(card.listId))
        .map(card => ({
          id: card.id,
          listId: card.listId,
          title: card.title,
          position: card.position,
        }));
      return { rows };
    }

    throw new Error(`Unhandled SQL in test pool: ${normalized}`);
  });

  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const pool = { connect } as unknown as Pick<Pool, 'connect'>;

  const cardRepo: CardMoveRepository<string> = {
    async transaction<T>(work: (tx: CardMoveTransaction<string>) => Promise<T>): Promise<T> {
      const tx: CardMoveTransaction<string> = {
        roles: {
          findRole: async ({ boardId, userId }) => {
            const member = members.get(`${boardId}:${userId}`);
            return member ? { userId: member.userId, boardId: member.boardId, role: member.role } : null;
          },
        },
        resources: {
          findList: async listId => {
            const list = lists.get(listId);
            return list ? { id: list.id, boardId: list.boardId } : null;
          },
          findCard: async cardId => {
            const card = cards.get(cardId);
            return card ? { id: card.id, listId: card.listId, position: card.position } : null;
          },
        },
        lockBoard: async boardId => boards.has(boardId),
        getCardStats: async () => ({ count: 0, lastKey: null }),
        insertCard: async data => ({
          id: randomUUID(),
          listId: data.listId,
          title: data.title,
          position: data.position,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
        moveCard: async ({ cardId, listId, position }) => {
          const existing = cards.get(cardId);
          if (!existing) throw new Error('Card not found');
          const updated: CardRecord<string> = {
            ...existing,
            listId,
            position,
            updatedAt: new Date('2026-11-03T12:00:00.000Z'),
          };
          cards.set(cardId, updated);
          return updated;
        },
      };
      return work(tx);
    },
  };

  return {
    boards,
    members,
    lists,
    cards,
    sqlCalls,
    query,
    release,
    pool,
    boardOperationsRepo: createBoardOperationsRepository(pool),
    cardRepo,
  };
}

describe('PBI-012 GET /api/boards/:boardId Board Snapshot & Drag-Drop Integration', () => {
  let app: FastifyInstance | undefined;
  const settings = config();
  const now = () => new Date('2026-11-03T08:00:00Z');
  const tokens = createTokens(settings, now);

  let authRepo = new MemoryRepository();

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
  });

  async function signToken(userId: string) {
    const user = { ...fixtureUser(null), id: userId };
    authRepo.users.set(userId, user);
    const session = await tokens.issue(userId);
    return session.accessToken;
  }

  async function createTestApp(state: ReturnType<typeof createStatefulTestPool>) {
    authRepo = new MemoryRepository();
    return buildApp({
      config: settings,
      repo: authRepo,
      now,
      passwords: { hash: async () => 'unused', verify: async () => false },
      boardOperationsRepo: state.boardOperationsRepo,
      cardRepo: state.cardRepo,
      cardAllocator: createFractionalCardKeyAllocator(),
    });
  }

  it('enforces authentication (401), board membership RBAC (403), and existence (404)', async () => {
    const state = createStatefulTestPool();
    const boardId = randomUUID();
    const memberUserId = randomUUID();
    const outsiderUserId = randomUUID();

    state.boards.set(boardId, {
      id: boardId,
      workspaceId: randomUUID(),
      name: 'Board Bảo Mật',
      description: 'Mô tả',
      createdAt: new Date('2026-11-03T08:00:00.000Z'),
    });
    state.members.set(`${boardId}:${memberUserId}`, {
      boardId,
      userId: memberUserId,
      role: 'Observer',
    });

    app = await createTestApp(state);

    // 1. Unauthenticated -> 401
    const unauthRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
    });
    expect(unauthRes.statusCode).toBe(401);

    // 2. Non-member -> 403
    const outsiderToken = await signToken(outsiderUserId);
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
      headers: { authorization: `Bearer ${outsiderToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // 3. Missing board -> 404
    const memberToken = await signToken(memberUserId);
    const missingRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${randomUUID()}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(missingRes.statusCode).toBe(404);

    // 4. Authorized Observer -> 200 with role: 'Observer'
    const okRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({
      data: {
        id: boardId,
        workspaceId: state.boards.get(boardId)!.workspaceId,
        name: 'Board Bảo Mật',
        description: 'Mô tả',
        createdAt: '2026-11-03T08:00:00.000Z',
        role: 'Observer',
        lists: [],
      },
    });
  });

  it('returns only lists and cards belonging to the board, ordered by list position and Fractional Indexing card key within a single transaction', async () => {
    const state = createStatefulTestPool();
    const boardId = randomUUID();
    const otherBoardId = randomUUID();
    const userId = randomUUID();

    state.boards.set(boardId, {
      id: boardId,
      workspaceId: randomUUID(),
      name: 'FlowBoard Sprint 12',
      description: null,
      createdAt: new Date('2026-11-03T09:00:00.000Z'),
    });
    state.boards.set(otherBoardId, {
      id: otherBoardId,
      workspaceId: randomUUID(),
      name: 'Other Secret Board',
      description: null,
      createdAt: new Date('2026-11-03T09:00:00.000Z'),
    });
    state.members.set(`${boardId}:${userId}`, { boardId, userId, role: 'Admin' });

    const listDoneId = randomUUID();
    const listTodoId = randomUUID();
    const otherBoardListId = randomUUID();

    // Seed lists out of position order (position 20 before position 10)
    state.lists.set(listDoneId, {
      id: listDoneId,
      boardId,
      title: 'Hoàn thành',
      position: 20,
      createdAt: new Date('2026-11-03T09:01:00.000Z'),
    });
    state.lists.set(listTodoId, {
      id: listTodoId,
      boardId,
      title: 'Cần làm',
      position: 10,
      createdAt: new Date('2026-11-03T09:02:00.000Z'),
    });
    state.lists.set(otherBoardListId, {
      id: otherBoardListId,
      boardId: otherBoardId,
      title: 'Cột bảng khác',
      position: 0,
      createdAt: new Date('2026-11-03T09:03:00.000Z'),
    });

    const card1Id = randomUUID();
    const card2Id = randomUUID();
    const cardMidId = randomUUID();
    const otherBoardCardId = randomUUID();

    // Seed cards out of fractional key order ('a1', 'a0', 'a0V')
    state.cards.set(card2Id, {
      id: card2Id,
      listId: listTodoId,
      title: 'Thẻ thứ ba',
      position: 'a1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cards.set(card1Id, {
      id: card1Id,
      listId: listTodoId,
      title: 'Thẻ đầu tiên',
      position: 'a0',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cards.set(cardMidId, {
      id: cardMidId,
      listId: listTodoId,
      title: 'Thẻ chèn giữa',
      position: 'a0V',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cards.set(otherBoardCardId, {
      id: otherBoardCardId,
      listId: otherBoardListId,
      title: 'Thẻ bảng khác không được lộ',
      position: 'a0',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    app = await createTestApp(state);
    const token = await signToken(userId);

    const response = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual({
      data: {
        id: boardId,
        workspaceId: state.boards.get(boardId)!.workspaceId,
        name: 'FlowBoard Sprint 12',
        description: null,
        createdAt: '2026-11-03T09:00:00.000Z',
        role: 'Admin',
        lists: [
          {
            id: listTodoId,
            title: 'Cần làm',
            position: 10,
            cards: [
              { id: card1Id, title: 'Thẻ đầu tiên', position: 'a0' },
              { id: cardMidId, title: 'Thẻ chèn giữa', position: 'a0V' },
              { id: card2Id, title: 'Thẻ thứ ba', position: 'a1' },
            ],
          },
          {
            id: listDoneId,
            title: 'Hoàn thành',
            position: 20,
            cards: [],
          },
        ],
      },
    });

    // Verify transactional read: BEGIN -> SELECT FOR UPDATE -> role check -> snapshot queries -> COMMIT
    expect(state.sqlCalls[0]?.sql).toBe('BEGIN');
    expect(state.sqlCalls[1]?.sql).toBe('SELECT id, name FROM boards WHERE id = $1 FOR UPDATE');
    expect(state.sqlCalls.at(-1)?.sql).toBe('COMMIT');
    expect(state.release).toHaveBeenCalledOnce();
  });

  it('completes full read -> move -> read cycle with consistent Fractional Indexing positions', async () => {
    const state = createStatefulTestPool();
    const boardId = randomUUID();
    const userId = randomUUID();
    const listTodoId = randomUUID();
    const listDoingId = randomUUID();
    const cardAId = randomUUID();
    const cardBId = randomUUID();
    const cardCId = randomUUID();

    state.boards.set(boardId, {
      id: boardId,
      workspaceId: randomUUID(),
      name: 'Board Kéo Thả',
      description: '',
      createdAt: new Date('2026-11-03T10:00:00.000Z'),
    });
    state.members.set(`${boardId}:${userId}`, { boardId, userId, role: 'Member' });

    state.lists.set(listTodoId, {
      id: listTodoId,
      boardId,
      title: 'Cần làm',
      position: 0,
      createdAt: new Date(),
    });
    state.lists.set(listDoingId, {
      id: listDoingId,
      boardId,
      title: 'Đang làm',
      position: 1,
      createdAt: new Date(),
    });

    state.cards.set(cardAId, {
      id: cardAId,
      listId: listTodoId,
      title: 'Card A',
      position: 'a0',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cards.set(cardBId, {
      id: cardBId,
      listId: listTodoId,
      title: 'Card B',
      position: 'a1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cards.set(cardCId, {
      id: cardCId,
      listId: listDoingId,
      title: 'Card C',
      position: 'a1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    app = await createTestApp(state);
    const token = await signToken(userId);
    const authHeader = { authorization: `Bearer ${token}` };

    // Step 1: Initial GET /api/boards/:boardId
    const initialRead = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
      headers: authHeader,
    });
    expect(initialRead.statusCode).toBe(200);
    const initialBoard = initialRead.json().data;
    expect(initialBoard.role).toBe('Member');
    expect(initialBoard.lists[0].cards.map((c: { id: string; position: string }) => [c.id, c.position])).toEqual([
      [cardAId, 'a0'],
      [cardBId, 'a1'],
    ]);

    // Step 2: PATCH /api/cards/:id/move — move Card B to top of listDoingId (before Card C with position 'a1')
    const moveRes = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${cardBId}/move`,
      headers: authHeader,
      payload: {
        targetListId: listDoingId,
        prevKey: null,
        nextKey: initialBoard.lists[1].cards[0].position,
      },
    });
    expect(moveRes.statusCode).toBe(200);
    const movedCard = moveRes.json().data;
    expect(movedCard.listId).toBe(listDoingId);
    expect(movedCard.position).toBe('a0V');

    // Step 3: Reload GET /api/boards/:boardId and verify updated lists & Fractional Indexing order
    const reloadRead = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}`,
      headers: authHeader,
    });
    expect(reloadRead.statusCode).toBe(200);
    const reloadedBoard = reloadRead.json().data;
    expect(reloadedBoard.lists[0].cards).toEqual([
      { id: cardAId, title: 'Card A', position: 'a0' },
    ]);
    expect(reloadedBoard.lists[1].cards).toEqual([
      { id: cardBId, title: 'Card B', position: 'a0V' },
      { id: cardCId, title: 'Card C', position: 'a1' },
    ]);
  });
});
