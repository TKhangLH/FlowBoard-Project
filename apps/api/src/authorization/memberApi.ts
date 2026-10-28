/** PBI-009 / Issue #45 — Tích hợp guard vào service/API thành viên Board.
 *
 * Minh họa cách gắn BoardAuthorization (guard) vào route thật bằng repository
 * DB thật. Các route DUOC ĐỊNH NGHĨA nhung CHƯA ĐĂNG KÝ vao `apps/api/index.ts`
 * (index.ts va /health giu nguyen). Dung khi main da co auth (PBI-006) + ket
 * noi DB, ta goi `registerMemberRoutes` de mount.
 *
 * Trung tam: middleware khong cache quyen; service lai kiem tra quyen mot lan
 * nua truoc khi goi nghiep vu (theo hop cong ban giao).
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AuthorizedBoard, AuthenticatedActor, BoardAction, BoardTarget } from './contracts.js';
import { createBoardAuthorization } from './service.js';
import { createBoardPermissionMiddleware } from './middleware.js';
import { createDbBoardReaders, type DbClient } from './repository.js';

export function createMemberAuthorization(db: DbClient) {
  return createBoardAuthorization(createDbBoardReaders(db));
}

export interface RegisterMemberRoutesOptions {
  app: FastifyInstance;
  db: DbClient;
  /** Principal do auth hien co (PBI-006) tao ra. KHONG doc userId tu body/header. */
  actorFromRequest: (request: FastifyRequest) => AuthenticatedActor | null | undefined;
}

export function registerMemberRoutes(options: RegisterMemberRoutesOptions): void {
  const { app, db, actorFromRequest } = options;
  const authorization = createMemberAuthorization(db);

  function guard(action: BoardAction, targetFromRequest: (request: FastifyRequest) => BoardTarget) {
    return createBoardPermissionMiddleware({ authorization, action, actorFromRequest, targetFromRequest });
  }

  async function run<T>(request: FastifyRequest, action: BoardAction, target: BoardTarget,
    operation: (context: AuthorizedBoard) => Promise<T>) {
    const actor = actorFromRequest(request);
    if (!actor) throw new Error('Unauthorized');
    return authorization.runAuthorized({ actor, action, target }, operation);
  }

  function boardIdOf(request: FastifyRequest): string {
    return (request.params as unknown as { boardId: string }).boardId;
  }
  function listIdOf(request: FastifyRequest): string {
    return (request.params as unknown as { listId: string }).listId;
  }

  // Vi du: Admin them thanh vien vao Board.
  app.route({
    method: 'POST',
    url: '/boards/:boardId/members',
    preHandler: [guard('board.member.add', (request) => ({ kind: 'board', boardId: boardIdOf(request) }))],
    handler: async (request) => run(request, 'board.member.add', { kind: 'board', boardId: boardIdOf(request) },
      async () => ({ ok: true })),
  });

  // Vi du: thanh vien tao Card trong List (guard giai quyet List cha -> Board).
  app.route({
    method: 'POST',
    url: '/boards/:boardId/lists/:listId/cards',
    preHandler: [guard('card.create', (request) => ({
      kind: 'list', listId: listIdOf(request), expectedBoardId: boardIdOf(request),
    }))],
    handler: async (request) => run(request, 'card.create', {
      kind: 'list', listId: listIdOf(request), expectedBoardId: boardIdOf(request),
    }, async () => ({ ok: true })),
  });

  // Vi du: Admin xoa Board.
  app.route({
    method: 'DELETE',
    url: '/boards/:boardId',
    preHandler: [guard('board.delete', (request) => ({ kind: 'board', boardId: boardIdOf(request) }))],
    handler: async (request) => run(request, 'board.delete', { kind: 'board', boardId: boardIdOf(request) },
      async () => ({ ok: true })),
  });
}
