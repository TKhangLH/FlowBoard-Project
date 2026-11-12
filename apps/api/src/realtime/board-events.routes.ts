import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { BoardRoleReader } from '../authorization/contracts.js';
import { canBoardAction } from '../authorization/policy.js';
import { BoardAuthorizationError } from '../authorization/service.js';
import { createBoardEventStream } from './board-event-stream.js';
import type { CardEventHub } from './card-events.js';

export const BOARD_EVENTS_PATH = '/api/boards/:boardId/events';
const paramsSchema = z.object({ boardId: z.string().uuid().transform(id => id.toLowerCase()) }).strict();
const querySchema = z.object({}).strict();

export async function boardEventRoutes(app: FastifyInstance, options: {
  hub: CardEventHub;
  roles: BoardRoleReader;
  verifySession: (request: FastifyRequest) => Promise<{ sub: string; exp: number } | null>;
  now: () => Date;
}) {
  const connections = new Set<() => void>();
  let closing = false;
  // onClose runs after active HTTP requests finish, which is too late for SSE.
  app.addHook('preClose', async () => {
    closing = true;
    for (const close of connections) close();
  });
  app.get(BOARD_EVENTS_PATH, { onRequest: app.authenticate }, async (request, reply) => {
    const params = paramsSchema.safeParse(request.params);
    if (!params.success || !querySchema.safeParse(request.query).success) {
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Tham số không hợp lệ.' });
    }
    const boardId = params.data.boardId;
    const userId = request.userId!;
    async function checkAccess() {
      const session = await options.verifySession(request);
      if (!session || session.sub !== userId) throw new BoardAuthorizationError(401);
      const membership = await options.roles.findRole({ userId, boardId });
      if (!membership || membership.userId !== userId || membership.boardId !== boardId
        || !canBoardAction(membership.role, 'board.read')) throw new BoardAuthorizationError(403);
      return session;
    }

    let session: { sub: string; exp: number };
    try {
      session = await checkAccess();
    } catch (error) {
      if (error instanceof BoardAuthorizationError) {
        return reply.code(error.statusCode).send({ message: error.message });
      }
      throw error;
    }
    // The client might disappear while authentication/authorization awaits DB.
    if (request.raw.destroyed || reply.raw.destroyed) return reply;
    // preClose may have run while this request was awaiting its initial grant.
    if (closing) return reply.code(503).send({ message: 'Dịch vụ đang đóng.' });

    const { stream, close } = createBoardEventStream({
      hub: options.hub, boardId, expiresAt: session.exp * 1000, now: options.now,
      checkAccess: async () => { await checkAccess(); },
      onClose: () => {
        connections.delete(close);
        reply.raw.off('close', close);
        request.raw.off('aborted', close);
        reply.raw.destroy();
      },
    });
    connections.add(close);
    reply.raw.once('close', close);
    request.raw.once('aborted', close);
    return reply
      .header('Content-Type', 'text/event-stream; charset=utf-8')
      .header('Cache-Control', 'no-store, no-cache, no-transform')
      .header('X-Accel-Buffering', 'no')
      .send(stream);
  });
}
