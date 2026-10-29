import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FeatureWorld } from './gherkin.world.js';
import { createBoardOperations } from '../../src/authorization/operations.js';

async function setup() {
  const world = await new FeatureWorld().init();
  await world.step('Một Board có tên "Board A" tồn tại');
  for (const role of ['Admin', 'Member', 'Observer']) {
    await world.step(`Người dùng "${role}" với vai trò "${role}" là thành viên của "Board A"`);
    await world.login(role);
  }
  await world.login('Guest');
  return world;
}

describe('production Board APIs and JWT verification, fixture repositories', () => {
  it('requires valid auth on every mounted operation and ignores forged actor headers', async () => {
    const w = await setup();
    try {
      const base = `/api/boards/${w.boardId}`;
      const routes = [
        ['GET', base], ['DELETE', base], ['POST', `${base}/members`],
        ['PATCH', `${base}/members/${w.user('Member')}`], ['DELETE', `${base}/members/${w.user('Member')}`],
        ['POST', `${base}/lists`], ['PATCH', `${base}/lists/${randomUUID()}`], ['DELETE', `${base}/lists/${randomUUID()}`],
        ['POST', `${base}/lists/${randomUUID()}/cards`], ['PATCH', `${base}/cards/${randomUUID()}`], ['DELETE', `${base}/cards/${randomUUID()}`],
      ] as const;
      for (const [method, url] of routes) {
        for (const authorization of [undefined, 'Bearer invalid.synthetic.token']) {
          const response = await w.app.inject({ method, url, headers: { ...(authorization ? { authorization } : {}), 'x-user-id': w.user('Admin'), 'x-role': 'Admin' } });
          expect(response.statusCode).toBe(401);
        }
      }
      expect(w.store.execute).not.toHaveBeenCalled();
    } finally { await w.app.close(); }
  });
  it('rejects forged membership/actor fields and malformed input without mutation', async () => {
    const w = await setup();
    try {
      for (const payload of [{ name: 'Forged', userId: w.user('Admin'), role: 'Admin' }, { name: '  ' }, { name: 'x'.repeat(101) }]) {
        await w.request('Admin', { method: 'POST', url: `/api/boards/${w.boardId}/lists`, payload });
        expect(w.status).toBe(400); expect(w.store.snapshot()).toEqual(w.before);
      }
      await w.request('Member', { method: 'POST', url: `/api/boards/${w.boardId}/members`, payload: { userId: w.user('Guest'), role: 'Admin', actor: w.user('Admin') } });
      expect(w.status).toBe(403);
      await w.request('Admin', { method: 'PATCH', url: `/api/boards/${w.boardId}/members/${w.user('Member')}`, payload: { userId: w.user('Guest'), role: 'Admin' } });
      expect(w.status).toBe(400);
      expect(w.store.execute).not.toHaveBeenCalled();
    } finally { await w.app.close(); }
  });
  it('sees role changes and removals using the same access token on subsequent calls', async () => {
    const w = await setup();
    try {
      const token = w.tokens.get('Member');
      const url = `/api/boards/${w.boardId}`;
      await w.request('Admin', { method: 'PATCH', url: `${url}/members/${w.user('Member')}`, payload: { role: 'Observer' } });
      expect(w.status).toBe(200);
      await w.request('Member', { method: 'POST', url: `${url}/lists`, payload: { name: 'Denied' } });
      expect(w.status).toBe(403); expect(w.store.snapshot()).toEqual(w.before);
      await w.request('Member', { method: 'GET', url }); expect(w.status).toBe(200);
      await w.request('Admin', { method: 'DELETE', url: `${url}/members/${w.user('Member')}` }); expect(w.status).toBe(200);
      await w.request('Member', { method: 'GET', url }); expect(w.status).toBe(403);
      expect(w.tokens.get('Member')).toBe(token);
    } finally { await w.app.close(); }
  });
  it('blocks self removal/demotion even with a second Admin, permits self Admin no-op', async () => {
    const w = await setup();
    try {
      const id = w.user('Other Admin');
      w.store.members.set(w.store.memberKey(w.boardId, id), { boardId: w.boardId, userId: id, role: 'Admin' });
      const url = `/api/boards/${w.boardId}/members/${w.user('Admin')}`;
      for (const role of ['Member', 'Observer']) {
        await w.request('Admin', { method: 'PATCH', url, payload: { role } });
        expect(w.status).toBe(403); expect(w.store.snapshot()).toEqual(w.before);
      }
      await w.request('Admin', { method: 'DELETE', url }); expect(w.status).toBe(403);
      const uppercaseSelf = `/api/boards/${w.boardId}/members/${w.user('Admin').toUpperCase()}`;
      await w.request('Admin', { method: 'DELETE', url: uppercaseSelf }); expect(w.status).toBe(403);
      await w.request('Admin', { method: 'PATCH', url: uppercaseSelf, payload: { role: 'Member' } }); expect(w.status).toBe(403);
      expect(w.store.execute).not.toHaveBeenCalled();
      await w.request('Admin', { method: 'PATCH', url, payload: { role: 'Admin' } }); expect(w.status).toBe(200);
    } finally { await w.app.close(); }
  });
  it('rejects cross-Board List/Card selectors with no writes', async () => {
    const w = await setup();
    try {
      const boardId = randomUUID(), listId = randomUUID(), cardId = randomUUID();
      w.store.boards.set(boardId, { id: boardId, name: 'Other' });
      w.store.lists.set(listId, { id: listId, boardId, name: 'Other List' });
      w.store.cards.set(cardId, { id: cardId, listId, name: 'Other Card', description: null });
      for (const request of [
        { method: 'PATCH' as const, url: `/api/boards/${w.boardId}/lists/${listId}`, payload: { name: 'Forged' } },
        { method: 'POST' as const, url: `/api/boards/${w.boardId}/lists/${listId}/cards`, payload: { name: 'Forged' } },
        { method: 'DELETE' as const, url: `/api/boards/${w.boardId}/cards/${cardId}` },
      ]) {
        await w.request('Admin', request); expect(w.status).toBe(403); expect(w.store.snapshot()).toEqual(w.before);
      }
      expect(w.store.execute).not.toHaveBeenCalled();
    } finally { await w.app.close(); }
  });
  it('returns 404 for missing resources and membership; defaults an unspecified new role to Member', async () => {
    const w = await setup();
    try {
      const base = `/api/boards/${w.boardId}`;
      for (const request of [
        { method: 'DELETE' as const, url: `/api/boards/${randomUUID()}` },
        { method: 'DELETE' as const, url: `${base}/cards/${randomUUID()}` },
        { method: 'PATCH' as const, url: `${base}/lists/${randomUUID()}`, payload: { name: 'Missing' } },
        { method: 'PATCH' as const, url: `${base}/members/${w.user('Guest')}`, payload: { role: 'Member' } },
        { method: 'DELETE' as const, url: `${base}/members/${w.user('Guest')}` },
      ]) { await w.request('Admin', request); expect(w.status).toBe(404); expect(w.store.snapshot()).toEqual(w.before); }
      await w.request('Admin', { method: 'POST', url: `${base}/members`, payload: { userId: w.user('Guest') } });
      expect(w.status).toBe(201); expect(w.response.data).toMatchObject({ role: 'Member' });
      await w.request('Admin', { method: 'POST', url: `${base}/members`, payload: { userId: w.user('Guest'), role: 'Admin' } });
      expect(w.status).toBe(409); expect(w.store.snapshot()).toEqual(w.before);
    } finally { await w.app.close(); }
  });
  it('does not return success when a write fails', async () => {
    const w = await setup();
    try {
      w.store.failWrite = true;
      await w.request('Admin', { method: 'POST', url: `/api/boards/${w.boardId}/lists`, payload: { name: 'Failure' } });
      expect(w.status).toBe(503); expect(w.store.snapshot()).toEqual(w.before);
    } finally { await w.app.close(); }
  });
  it('checks the service directly without relying on route middleware', async () => {
    const w = await setup();
    try {
      const service = createBoardOperations(w.store);
      await expect(service.run({ actor: { userId: w.user('Observer') }, boardId: w.boardId,
        target: { kind: 'board', boardId: w.boardId }, operation: { type: 'createList', data: { name: 'Denied' } } })).rejects.toMatchObject({ statusCode: 403 });
      await expect(service.run({ actor: null, boardId: w.boardId,
        target: { kind: 'board', boardId: w.boardId }, operation: { type: 'deleteBoard', data: {} } })).rejects.toMatchObject({ statusCode: 401 });
      expect(w.store.execute).not.toHaveBeenCalled();
    } finally { await w.app.close(); }
  });
});
