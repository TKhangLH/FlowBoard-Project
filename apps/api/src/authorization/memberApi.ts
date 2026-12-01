import { publishCatalogChanges, publishViewChanges } from '../realtime/catalog-changes.js';
import type { FastifyInstance } from 'fastify';
import type { BoardTarget } from './contracts.js';
import { createBoardOperations, type BoardOperationsRepository, type OperationName } from './operations.js';
import { extractClientId, type BoardRealtimeHub } from '../realtime/board-realtime.js';

/** Mounted by buildApp; authentication is the existing access-token verifier. */
export async function registerMemberRoutes(
  app: FastifyInstance,
  options: {
    repo: BoardOperationsRepository;
    listCardFixtures?: true;
    boardEndpoints?: true;
    boardRealtime?: BoardRealtimeHub;
  },
) {
  if (options.listCardFixtures && process.env.NODE_ENV !== 'test') {
    throw new Error('Unreleased List/Card routes are restricted to test fixtures');
  }
  const service = createBoardOperations(options.repo);
  publishCatalogChanges(app);
  publishViewChanges(app);
  app.addHook('onRequest', app.authenticate);
  function route(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, type: OperationName, kind: BoardTarget['kind']) {
    app.route({ method, url, handler: async (request, reply) => {
      const p = request.params as { boardId: string; listId: string; cardId: string; userId: string };
      const target: BoardTarget = kind === 'board' ? { kind, boardId: p.boardId }
        : kind === 'list' ? { kind, listId: p.listId, expectedBoardId: p.boardId }
        : { kind, cardId: p.cardId, expectedBoardId: p.boardId };
      let data: unknown = request.body ?? {};
      if (type === 'removeMember') data = { userId: p.userId };
      if (type === 'changeRole') {
        if (!data || typeof data !== 'object' || Array.isArray(data) || 'userId' in data) {
          return reply.code(400).send({ message: 'Invalid operation data' });
        }
        data = { ...data, userId: p.userId };
      }
      const result = await service.run({ actor: request.userId ? { userId: request.userId } : null,
        boardId: p.boardId, target, operation: { type, data } });

      if (options.boardRealtime && request.userId) {
        const clientId = extractClientId(request.headers);
        if (type === 'removeMember' && p.userId) {
          options.boardRealtime.evictUserFromBoard(p.boardId, p.userId, request.userId, 'member_removed');
          options.boardRealtime.publish({
            type: 'member:removed',
            boardId: p.boardId,
            actorUserId: request.userId,
            clientId,
            payload: { userId: p.userId },
          });
        } else if (type === 'changeRole' && p.userId) {
          const role = (result as { role?: string } | null)?.role ?? (data as { role?: string }).role;
          options.boardRealtime.publish({
            type: 'member:role_updated',
            boardId: p.boardId,
            actorUserId: request.userId,
            clientId,
            payload: { userId: p.userId, role },
          });
        } else if (type === 'deleteCard' && p.cardId) {
          options.boardRealtime.publish({
            type: 'card:deleted',
            boardId: p.boardId,
            actorUserId: request.userId,
            clientId,
            payload: { cardId: p.cardId },
          });
        }
      }

      return reply.code(type === 'addMember' || type === 'createList' || type === 'createCard' ? 201 : 200).send({ data: result });
    } });
  }
  if (options.boardEndpoints) {
    route('GET', '/api/boards/:boardId', 'readBoard', 'board');
    route('DELETE', '/api/boards/:boardId', 'deleteBoard', 'board');
  }
  route('POST', '/api/boards/:boardId/members', 'addMember', 'board');
  route('PATCH', '/api/boards/:boardId/members/:userId', 'changeRole', 'board');
  route('DELETE', '/api/boards/:boardId/members/:userId', 'removeMember', 'board');
  const preferencesPath = '/api/boards/:boardId/table-view/preferences';
  for (const method of ['GET', 'PUT'] as const) {
    app.route<{ Params: { boardId: string } }>({
      method,
      url: preferencesPath,
      handler: async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        const boardId = request.params.boardId.toLowerCase();
        const data = await service.run({
          actor: request.userId ? { userId: request.userId } : null,
          boardId,
          target: { kind: 'board', boardId },
          operation: method === 'GET'
            ? { type: 'readTableViewPreferences', data: {} }
            : { type: 'saveTableViewPreferences', data: request.body },
        });
        return { data };
      },
    });
  }
  // 010/011 schema and migrations are not approved/deployed. Never mount these
  // from index.ts; official feature steps use explicit, test-only storage fixtures.
  if (!options.listCardFixtures) return;
  route('POST', '/api/boards/:boardId/lists', 'createList', 'board');
  route('PATCH', '/api/boards/:boardId/lists/:listId', 'updateList', 'list');
  route('DELETE', '/api/boards/:boardId/lists/:listId', 'deleteList', 'list');
  route('POST', '/api/boards/:boardId/lists/:listId/cards', 'createCard', 'list');
  route('PATCH', '/api/boards/:boardId/cards/:cardId', 'updateCard', 'card');
  route('DELETE', '/api/boards/:boardId/cards/:cardId', 'deleteCard', 'card');
}
