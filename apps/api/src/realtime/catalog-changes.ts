import type { FastifyInstance } from 'fastify';
import { extractClientId } from './board-realtime.js';

export function publishCatalogChanges(app: FastifyInstance) {
  app.addHook('onResponse', async (request, reply) => {
    if (request.userId && reply.statusCode < 300 && ['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      app.boardRealtime?.notifyCatalogChanged();
    }
  });
}

export function publishViewChanges(app: FastifyInstance) {
  app.addHook('onResponse', async (request, reply) => {
    if (!request.userId || reply.statusCode >= 300 || !['PUT', 'DELETE'].includes(request.method)) return;
    const { boardId } = request.params as { boardId: string };
    app.boardRealtime?.notifyUser(request.userId, {
      type: 'view:changed', boardId, clientId: extractClientId(request.headers),
    });
  });
}
