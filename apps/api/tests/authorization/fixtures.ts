import Fastify from 'fastify';
import { vi } from 'vitest';
import type { AuthenticatedActor, BoardAction, BoardRoleReader, BoardResourceReader, BoardTarget } from '../../src/authorization/contracts.js';
import { createBoardAuthorization } from '../../src/authorization/service.js';
import { createBoardPermissionMiddleware } from '../../src/authorization/middleware.js';

/** Entirely synthetic. No database, token verification or production auth adapter. */
export function fixtureReaders(role: string | null = 'Member', boardId = 'board-a') {
  const membership = role === null ? null : { userId: 'user-1', boardId, role };
  const roles: BoardRoleReader = { findRole: vi.fn(async input => input.userId === 'user-1' && input.boardId === boardId ? membership : null) };
  const resources: BoardResourceReader = {
    findList: vi.fn(async id => id === 'list-a' ? { id, boardId: 'board-a' }
      : id === 'list-b' ? { id, boardId: 'board-b' } : null),
    findCard: vi.fn(async id => id === 'card-a' ? { id, listId: 'list-a' }
      : id === 'card-b' ? { id, listId: 'list-b' } : null),
  };
  return { roles, resources };
}

export function targetFor(action: BoardAction): BoardTarget {
  if (action === 'card.create') return { kind: 'list', listId: 'list-a', expectedBoardId: 'board-a' };
  if (action.startsWith('card.')) return { kind: 'card', cardId: 'card-a', expectedBoardId: 'board-a' };
  if (action.startsWith('list.') && action !== 'list.create') return { kind: 'list', listId: 'list-a', expectedBoardId: 'board-a' };
  return { kind: 'board', boardId: 'board-a' };
}

export function routeFixture(readers = fixtureReaders(), actor: AuthenticatedActor | null = { userId: 'user-1' }) {
  const app = Fastify({ logger: false });
  const principals = new WeakMap<object, AuthenticatedActor>();
  const write = vi.fn(async () => ({ written: true }));
  const authorization = createBoardAuthorization(readers);
  const authFixture = vi.fn(async (request: object) => { if (actor) principals.set(request, actor); });
  const actorFromRequest = (request: object) => principals.get(request);
  function register(method: 'PATCH' | 'POST' | 'DELETE', url: string, action: BoardAction,
    resolveTarget: (params: Record<string, string>) => BoardTarget) {
    const targetFromRequest = (request: { params: unknown }) => resolveTarget(request.params as Record<string, string>);
    app.route({ method, url, preHandler: [authFixture, createBoardPermissionMiddleware({
      authorization, action, actorFromRequest, targetFromRequest,
    })], handler: async request => authorization.runAuthorized({ actor: actorFromRequest(request),
      action, target: targetFromRequest(request) }, write) });
  }
  register('PATCH', '/boards/:boardId/cards/:cardId', 'card.update', p => ({ kind: 'card', cardId: p.cardId, expectedBoardId: p.boardId }));
  register('PATCH', '/boards/:boardId/lists/:listId', 'list.update', p => ({ kind: 'list', listId: p.listId, expectedBoardId: p.boardId }));
  register('POST', '/boards/:boardId/lists/:listId/cards', 'card.create', p => ({ kind: 'list', listId: p.listId, expectedBoardId: p.boardId }));
  register('DELETE', '/boards/:boardId', 'board.delete', p => ({ kind: 'board', boardId: p.boardId }));
  return { app, write, authorization, readers, authFixture };
}
