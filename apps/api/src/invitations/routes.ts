import { publishCatalogChanges } from '../realtime/catalog-changes.js';
import type { FastifyInstance } from 'fastify';
import type { InvitationService } from './service.js';
import { InvitationError, type ScopeType } from './schema.js';
import { safeFailure } from '../diagnostics.js';
import type { InAppNotificationService } from '../notifications/contracts.js';

export async function invitationRoutes(
  app: FastifyInstance,
  options: { service: InvitationService; inAppNotifications?: InAppNotificationService },
) {
  publishCatalogChanges(app);
  const { service, inAppNotifications } = options;
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store'); reply.header('Referrer-Policy', 'no-referrer');
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof InvitationError) return reply.code(error.statusCode).send({ message: error.message,
      ...(error.code ? { code: error.code } : {}), ...(error.details ? { details: error.details } : {}) });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ message: status === 403 ? 'Forbidden' : 'Yêu cầu không hợp lệ.' });
    request.log.error({ event: 'invitation_request_failed', ...safeFailure(error) }, 'Invitation request failed');
    return reply.code(503).send({ message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.' });
  });
  for (const type of ['board', 'workspace'] as ScopeType[]) {
    // Workspace already uses :id. Fastify requires consistent parameter names.
    const path = type === 'board' ? '/api/boards/:boardId/invitations' : '/api/workspaces/:id/invitations';
    for (const [method, suffix, action] of [
      ['POST', '/email', 'email'], ['POST', '/links', 'link'], ['GET', '', 'list'],
      ['PATCH', '/:inviteId', 'role'], ['DELETE', '/:inviteId', 'revoke'],
    ] as const) {
      app.route<{ Params: { boardId?: string; id?: string; inviteId: string } }>({ method, url: path + suffix,
        preHandler: app.authenticate,
        handler: async (request, reply) => {
          const scope = { type, id: (request.params.boardId ?? request.params.id)! };
          const actor = request.userId!;
          const data = action === 'email' || action === 'link' ? await service.create(scope, actor, action, request.body)
            : action === 'list' ? await service.list(scope, actor)
              : await service.manage(scope, actor, request.params.inviteId, action, request.body);
          if (action === 'email' && inAppNotifications && Array.isArray(data)) {
            const inviteeEmails = data
              .map(item => (item && typeof item === 'object' && 'email' in item && typeof item.email === 'string' ? item.email : null))
              .filter((email): email is string => Boolean(email));
            if (inviteeEmails.length > 0) {
              await inAppNotifications.notifyInvitation({
                scopeType: type,
                scopeId: scope.id,
                inviteeEmails,
                actorUserId: actor,
              });
            }
          }
          return reply.code(action === 'email' || action === 'link' ? 201 : 200).send({ data });
        },
      });
    }
  }
  app.get<{ Params: { token: string } }>('/api/invitations/:token', async request => ({ data: await service.preview(request.params.token) }));
  app.post<{ Params: { token: string } }>('/api/invitations/:token/accept', { preHandler: app.authenticate },
    async request => ({ data: await service.accept(request.params.token, request.userId!) }));
}
