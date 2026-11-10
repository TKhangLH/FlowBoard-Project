import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { createCardListReader } from '../src/cards/card-list.js';
import type { Pool } from 'pg';
import type { CardCreateRepository, CardCreateTransaction, CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function fixture(role: BoardRole | null = 'Member', readCards?: ReturnType<typeof createCardListReader>) {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-10-30T00:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const boardId = randomUUID();
  const listId = randomUUID();
  const list = { id: listId, boardId };

  const tx: CardCreateTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => {
        if (role === null) return null;
        return { ...selector, role };
      }),
    },
    resources: {
      findList: vi.fn(async id => (id === listId ? list : null)),
      findCard: vi.fn(async () => null),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 0, lastKey: null })),
    insertCard: vi.fn(async (data: { boardId: string; listId: string; title: string; position: string }): Promise<CardRecord<string>> => ({
      id: randomUUID(),
      listId: data.listId,
      title: data.title,
      position: data.position,
      createdAt: now(),
      updatedAt: now(),
    })),
  };

  const repository: CardCreateRepository<string> = {
    transaction: async work => work(tx),
  };
  const allocator = createFractionalCardKeyAllocator();
  const service = createCardService(repository, allocator);

  app.register(cardRoutes, { service, readCards });
  await app.ready();

  const url = `/api/boards/${boardId}/lists/${listId}/cards`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return { app, user, session, boardId, listId, tx, repository, allocator, service, url, headers };
}

describe('Board card listing', () => {
  it('returns a flat page and validates the query before reading the board', async () => {
    const readCards = vi.fn(async () => ({ cards: [], nextOffset: null }));
    const { app, boardId, headers, user } = await fixture('Observer', readCards);
    const url = `/api/boards/${boardId}/cards`;

    expect((await app.inject({ url })).statusCode).toBe(401);
    expect((await app.inject({ url: `${url}?limit=101`, headers })).statusCode).toBe(400);
    expect(readCards).not.toHaveBeenCalled();

    const response = await app.inject({ url: `${url}?groupBy=list&sortBy=dueDate&assigneeId=unassigned`, headers });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { cards: [], nextOffset: null } });
    expect(readCards).toHaveBeenCalledWith(user.id, boardId, {
      groupBy: 'list', sortBy: 'dueDate', assigneeId: 'unassigned', limit: 50, offset: 0,
    });
  });

  it('denies a non-member before querying cards', async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    const readCards = createCardListReader({ query } as unknown as Pick<Pool, 'query'>);
    const { app, boardId, headers } = await fixture(null, readCards);
    const response = await app.inject({ url: `/api/boards/${boardId}/cards`, headers });

    expect(response.statusCode).toBe(403);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls).toEqual([[expect.stringContaining('FROM board_members'), [expect.any(String), boardId]]]);
  });
});

describe('Card HTTP Routes and Error Mapping', () => {
  it('creates a card and returns 201 with DTO when authorized and valid', async () => {
    const f = fixture('Member');
    const response = await (await f).app.inject({
      method: 'POST',
      url: (await f).url,
      headers: (await f).headers,
      payload: { title: 'Thiết kế giao diện Đăng nhập' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const json = response.json();
    expect(json.data).toMatchObject({
      listId: (await f).listId,
      title: 'Thiết kế giao diện Đăng nhập',
      position: 'a0',
    });
    expect(typeof json.data.id).toBe('string');
    expect(typeof json.data.createdAt).toBe('string');
    expect(typeof json.data.updatedAt).toBe('string');
  });

  it('rejects unauthenticated requests with 401', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      payload: { title: 'No token' },
    });
    expect(response.statusCode).toBe(401);
  });

  it.each([
    ['', 'Tiêu đề thẻ không được để trống'],
    ['   ', 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng'],
    ['x'.repeat(256), 'Tiêu đề thẻ quá dài, tối đa 255 ký tự'],
  ])('rejects invalid title %j with Gherkin message: %s', async (title, expectedMessage) => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.message).toBe(expectedMessage);
  });

  it('rejects extra body fields or query params with 400', async () => {
    const f = await fixture('Member');
    const resExtraBody = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Valid title', extraField: true },
    });
    expect(resExtraBody.statusCode).toBe(400);

    const resQuery = await f.app.inject({
      method: 'POST',
      url: `${f.url}?forbidden=true`,
      headers: f.headers,
      payload: { title: 'Valid title' },
    });
    expect(resQuery.statusCode).toBe(400);
  });

  it('returns 403 when user is an Observer or non-member', async () => {
    const f = await fixture('Observer');
    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Observer write' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
  });

  it('returns 404 when list does not exist', async () => {
    const f = await fixture('Member');
    f.tx.resources.findList = vi.fn(async () => null);

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Missing list' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy danh sách.');
  });

  it('returns 404 when board does not exist', async () => {
    const f = await fixture('Member');
    f.tx.lockBoard = vi.fn(async () => false);

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Missing board' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy bảng.');
  });

  it('returns 409 when column reaches CARD_MAX_LIMIT (500)', async () => {
    const f = await fixture('Member');
    f.tx.getCardStats = vi.fn(async () => ({ count: 500, lastKey: 'tail' }));

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Card 501' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toBe('Danh sách đã đạt số lượng thẻ tối đa');
  });

  it('sanitizes unexpected internal errors and returns 500 with Gherkin message', async () => {
    const f = await fixture('Member');
    f.tx.insertCard = vi.fn(async () => {
      throw new Error('Database connection unexpectedly dropped');
    });

    const response = await f.app.inject({
      method: 'POST',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Error card' },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json().error.message).toBe('Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau.');
  });
});
