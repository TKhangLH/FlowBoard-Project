import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { listRoutes } from '../src/routes/list.routes.js';
import { createListService, ListError, type ListErrorCode } from '../src/services/list.service.js';
import type { BoardAuthorization, ListRecord, ListRepository, ListTransaction } from '../src/repositories/list.repository.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

async function fixture(mount = true) {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-10-29T00:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);
  // Real token verifier/authenticate; no login/password flow or database in this fixture.
  const app = await buildApp({ config: settings, repo: authRepo, now,
    passwords: { hash: async () => 'unused', verify: async () => false } });
  apps.push(app);
  const boardId = randomUUID();
  const list: ListRecord = { id: randomUUID(), boardId, title: 'Todo', position: 0,
    createdAt: now(), updatedAt: now() };
  const tx = {
    lockBoard: vi.fn(async () => true),
    findList: vi.fn(async (board: string, id: string) => board === boardId && id === list.id ? list : null),
    titleExists: vi.fn(async () => false),
    getBoardListStats: vi.fn(async () => ({ count: 1, maxPosition: 0 })),
    createList: vi.fn(async (input: { boardId: string; title: string; position: number }) => ({ ...list, ...input, id: randomUUID() })),
    updateTitle: vi.fn(async (_board: string, _id: string, title: string) => ({ ...list, title })),
    countCards: vi.fn(async () => 0),
    deleteListAndCards: vi.fn(async () => {}),
    deleteEmptyList: vi.fn(async (): Promise<'deleted' | 'not-empty'> => 'deleted'),
  } satisfies ListTransaction;
  // Control flow only: no rollback/commit or concurrent DB behavior is simulated.
  const repo: ListRepository = { transaction: work => work(tx) };
  const authorization: BoardAuthorization = { assertPermission: vi.fn(async (_tx, input) => {
    if (input.actorId !== user.id || input.boardId !== boardId) {
      throw Object.assign(new Error('Private membership details'), { statusCode: 403 });
    }
  }) };
  const actual = createListService(repo, authorization);
  const service = { create: vi.fn(actual.create), update: vi.fn(actual.update), delete: vi.fn(actual.delete) };
  if (mount) app.register(listRoutes, { service });
  // Sibling route proves the List error handler stays inside its plugin scope.
  app.get('/fixture/sibling-error', async () => { throw new ListError(409, 'LIST_TITLE_EXISTS', 'private'); });
  await app.ready();
  return { app, user, authRepo, session, boardId, list, tx, repo, authorization, service,
    headers: { authorization: `Bearer ${session.accessToken}` },
    collection: `/api/boards/${boardId}/lists`, item: `/api/boards/${boardId}/lists/${list.id}` };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
function noService(f: Fixture) {
  for (const method of Object.values(f.service)) expect(method).not.toHaveBeenCalled();
}
function noWrites(f: Fixture) {
  expect(f.tx.createList).not.toHaveBeenCalled();
  expect(f.tx.updateTitle).not.toHaveBeenCalled();
  expect(f.tx.deleteListAndCards).not.toHaveBeenCalled();
  expect(f.tx.deleteEmptyList).not.toHaveBeenCalled();
}

describe('List HTTP plugin', () => {
  it('requires existing authentication at registration', async () => {
    const app = Fastify(); apps.push(app);
    const service = { create: vi.fn(), update: vi.fn(), delete: vi.fn() };
    app.register(listRoutes, { service });
    await expect(app.ready()).rejects.toThrow('List routes require existing authentication');
  });
  it('is not mounted by buildApp and preserves health', async () => {
    const f = await fixture(false);
    expect((await f.app.inject({ method: 'POST', url: f.collection, headers: f.headers, payload: { title: 'Next' } })).statusCode).toBe(404);
    expect((await f.app.inject('/health')).statusCode).toBe(200);
    noService(f);
  });
  it('creates, renames and deletes through the real service with authenticated actor', async () => {
    const f = await fixture();
    const created = await f.app.inject({ method: 'POST', url: f.collection, headers: f.headers, payload: { title: ' Next ' } });
    expect(created.statusCode).toBe(201);
    expect(created.json().data).toEqual({ id: expect.any(String), boardId: f.boardId, title: 'Next', position: 1,
      createdAt: '2026-10-29T00:00:00.000Z', updatedAt: '2026-10-29T00:00:00.000Z' });
    expect(created.headers['cache-control']).toBe('no-store');
    expect(f.service.create).toHaveBeenCalledExactlyOnceWith(f.user.id, { boardId: f.boardId, title: 'Next' });
    const updated = await f.app.inject({ method: 'PATCH', url: f.item, headers: f.headers, payload: { title: ' Backlog ' } });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data).toMatchObject({ id: f.list.id, title: 'Backlog', position: 0 });
    expect(f.service.update).toHaveBeenCalledExactlyOnceWith(f.user.id, { boardId: f.boardId, listId: f.list.id, title: 'Backlog' });
    const deleted = await f.app.inject({ method: 'DELETE', url: f.item, headers: f.headers });
    expect(deleted.statusCode).toBe(200); expect(deleted.json()).toEqual({ data: null });
    expect(f.service.delete).toHaveBeenCalledExactlyOnceWith(f.user.id, { boardId: f.boardId, listId: f.list.id, confirmDeleteCards: false });
    for (const action of ['list.create', 'list.update', 'list.delete']) {
      expect(f.authorization.assertPermission).toHaveBeenCalledWith(f.tx, { actorId: f.user.id, boardId: f.boardId, action });
    }
  });
  it.each(['POST', 'PATCH', 'DELETE'] as const)('blocks unauthenticated %s before service execution', async method => {
    const f = await fixture();
    for (const authorization of [undefined, 'Bearer invalid', `Bearer ${f.session.refreshToken}`]) {
      const response = await f.app.inject({ method, url: method === 'POST' ? f.collection : f.item,
        headers: authorization ? { authorization } : {} });
      expect(response.statusCode).toBe(401);
    }
    f.authRepo.users.delete(f.user.id);
    expect((await f.app.inject({ method, url: method === 'POST' ? f.collection : f.item, headers: f.headers })).statusCode).toBe(401);
    noService(f); noWrites(f);
  });
  it.each(['POST', 'PATCH'] as const)('strictly validates %s title and body fields', async method => {
    const f = await fixture();
    for (const payload of [{}, { title: '  ' }, { title: 'x'.repeat(256) }, { title: null },
      { title: 'Next', boardId: randomUUID() }, { title: 'Next', listId: randomUUID() },
      { title: 'Next', actorId: randomUUID() }, { title: 'Next', userId: randomUUID() },
      { title: 'Next', role: 'Admin' }, { title: 'Next', position: 7 }]) {
      const response = await f.app.inject({ method, url: method === 'POST' ? f.collection : f.item, headers: f.headers, payload });
      expect(response.statusCode).toBe(400); expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    noService(f); noWrites(f);
  });
  it('rejects invalid route IDs, query flags and malformed delete bodies before service calls', async () => {
    const f = await fixture();
    const requests = [
      { method: 'POST' as const, url: '/api/boards/bad/lists', payload: { title: 'Next' } },
      { method: 'PATCH' as const, url: `${f.collection}/bad`, payload: { title: 'Next' } },
      { method: 'DELETE' as const, url: `${f.collection}/bad` },
      { method: 'DELETE' as const, url: `${f.item}?confirmDeleteCards=true` },
      { method: 'DELETE' as const, url: f.item, payload: { confirmDeleteCards: 'false' } },
      { method: 'DELETE' as const, url: f.item, payload: { force: true } },
    ];
    for (const request of requests) expect((await f.app.inject({ ...request, headers: f.headers })).statusCode).toBe(400);
    expect((await f.app.inject({ method: 'DELETE', url: f.item,
      headers: { ...f.headers, 'content-type': 'application/json' }, payload: 'null' })).statusCode).toBe(400);
    noService(f); noWrites(f);
  });
  it('sanitizes parser errors and unsupported content types', async () => {
    const f = await fixture();
    const malformed = await f.app.inject({ method: 'POST', url: f.collection,
      headers: { ...f.headers, 'content-type': 'application/json' }, payload: '{private-invalid-json' });
    expect(malformed.statusCode).toBe(400); expect(malformed.json().error.code).toBe('INVALID_REQUEST');
    expect(malformed.body).not.toContain('private-invalid-json');
    const unsupported = await f.app.inject({ method: 'POST', url: f.collection,
      headers: { ...f.headers, 'content-type': 'application/xml' }, payload: '<private />' });
    expect(unsupported.statusCode).toBe(415);
    noService(f);
  });
  it('ignores forged identity headers and uses request.userId', async () => {
    const f = await fixture();
    const response = await f.app.inject({ method: 'POST', url: f.collection,
      headers: { ...f.headers, 'x-user-id': randomUUID(), 'x-role': 'Admin' }, payload: { title: 'Next' } });
    expect(response.statusCode).toBe(201);
    expect(f.service.create).toHaveBeenCalledWith(f.user.id, { boardId: f.boardId, title: 'Next' });
  });
  it.each(['POST', 'PATCH', 'DELETE'] as const)('retains service permission checks for %s and sanitizes denial', async method => {
    const f = await fixture();
    vi.mocked(f.authorization.assertPermission).mockRejectedValue(Object.assign(new Error('private-role-data'), { statusCode: 403 }));
    const response = await f.app.inject({ method, url: method === 'POST' ? f.collection : f.item,
      headers: f.headers, ...(method === 'DELETE' ? {} : { payload: { title: 'Next' } }) });
    expect(response.statusCode).toBe(403); expect(response.json().error.code).toBe('FORBIDDEN');
    expect(response.body).not.toContain('private-role-data');
    expect(f.authorization.assertPermission).toHaveBeenCalledTimes(1);
    noWrites(f);
  });
  it('rejects wrong Board and wrong List without writes', async () => {
    const f = await fixture();
    const foreign = await f.app.inject({ method: 'PATCH', url: `/api/boards/${randomUUID()}/lists/${f.list.id}`,
      headers: f.headers, payload: { title: 'Next' } });
    expect(foreign.statusCode).toBe(403);
    const missing = await f.app.inject({ method: 'DELETE', url: `${f.collection}/${randomUUID()}`, headers: f.headers });
    expect(missing.statusCode).toBe(404); expect(missing.json().error.code).toBe('LIST_NOT_FOUND');
    noWrites(f);
  });
  it('returns 409 without confirmation and cascades deletion after confirmation', async () => {
    const f = await fixture(); f.tx.countCards.mockResolvedValue(2);
    const initial = await f.app.inject({ method: 'DELETE', url: f.item, headers: f.headers });
    expect(initial.statusCode).toBe(409);
    expect(initial.json()).toMatchObject({ error: { code: 'LIST_NOT_EMPTY', details: { cardCount: 2 } } });
    const confirmed = await f.app.inject({ method: 'DELETE', url: f.item, headers: f.headers, payload: { confirmDeleteCards: true } });
    expect(confirmed.statusCode).toBe(200);
    expect(f.tx.deleteListAndCards).toHaveBeenCalledExactlyOnceWith(f.boardId, f.list.id);
  });
  it.each([
    ['VALIDATION_ERROR', 400], ['UNAUTHENTICATED', 401], ['BOARD_NOT_FOUND', 404], ['LIST_NOT_FOUND', 404],
    ['LIST_TITLE_EXISTS', 409], ['LIST_LIMIT_REACHED', 409], ['LIST_POSITION_EXHAUSTED', 409],
  ] as const)('maps %s using fixed status/message without leaking exception text', async (code: ListErrorCode, status) => {
    const f = await fixture();
    f.service.create.mockRejectedValue(new ListError(500, code, 'private SQL details'));
    const response = await f.app.inject({ method: 'POST', url: f.collection, headers: f.headers, payload: { title: 'Next' } });
    expect(response.statusCode).toBe(status); expect(response.json().error.code).toBe(code);
    expect(response.body).not.toContain('private SQL details'); noWrites(f);
  });
  it.each(['reader', 'writer', 'transaction', 'authorization'] as const)('returns sanitized 503 for %s rejection, never success', async step => {
    const f = await fixture(); const failure = new Error('private driver parameters');
    if (step === 'reader') f.tx.titleExists.mockRejectedValue(failure);
    if (step === 'writer') f.tx.createList.mockRejectedValue(failure);
    if (step === 'transaction') f.repo.transaction = async () => { throw failure; };
    if (step === 'authorization') vi.mocked(f.authorization.assertPermission).mockRejectedValue(Object.assign(failure, { statusCode: 503 }));
    const response = await f.app.inject({ method: 'POST', url: f.collection, headers: f.headers, payload: { title: 'Next' } });
    expect(response.statusCode).toBe(503); expect(response.json().error.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.body).not.toContain('private driver parameters');
    if (step !== 'writer') noWrites(f);
  });
  it('does not change the parent error handler', async () => {
    const f = await fixture();
    const response = await f.app.inject('/fixture/sibling-error');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.' });
  });
});
