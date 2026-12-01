import { z } from 'zod';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { extractClientId } from './board-realtime.js';

export function publishBoardDetailChanges(app: FastifyInstance, resource: 'attachments' | 'labels' | 'assignees' | 'checklists') {
  const checklistCards = new WeakMap<FastifyRequest, string>();
  if (resource === 'checklists') {
    app.addHook('preHandler', async request => {
      if (!request.userId || request.method === 'GET' || !app.boardRealtime) return;
      const params = request.params as { cardId?: string; checklistId?: string; id?: string };
      if (params.cardId) return;
      const key = z.uuid().safeParse(params.checklistId ?? params.id);
      if (!key.success) return;
      const cardId = await app.boardRealtime.findChecklistCardId(key.data, request.routeOptions.url?.startsWith('/api/checklist-items/') === true);
      if (cardId) checklistCards.set(request, cardId);
    });
  }
  app.addHook('onResponse', async (request, reply) => {
    if (!app.boardRealtime || !request.userId || reply.statusCode >= 300 ||
        !['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) return;
    const params = request.params as { boardId?: string; cardId?: string; id?: string };
    const cardId = params.cardId ?? (resource === 'checklists' ? checklistCards.get(request) : params.id);
    const boardId = params.boardId ?? (cardId && await app.boardRealtime.findBoardIdByCardId(cardId));
    if (boardId) app.boardRealtime.publish({
      type: 'board:details_changed', boardId, actorUserId: request.userId,
      clientId: extractClientId(request.headers), payload: { resource, cardId },
    });
  });
}
