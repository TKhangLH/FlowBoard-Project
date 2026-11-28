import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PushNotificationService } from './contracts.js';

const installationSchema = z.object({
  fid: z.string().trim().min(20).max(128),
}).strict();

export async function pushInstallationRoutes(
  app: FastifyInstance,
  { service }: { service: PushNotificationService },
) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Push installation routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!request.userId) {
      return reply.code(401).send({
        code: 'UNAUTHENTICATED',
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      });
    }
  });

  app.post('/api/push/installations', async (request, reply) => {
    if (!service.deliveryConfigured) {
      return reply.code(503).send({
        code: 'PUSH_NOT_CONFIGURED',
        message: 'Thông báo đẩy chưa được cấu hình trên máy chủ.',
      });
    }
    const parsed = installationSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Firebase Installation ID không hợp lệ.',
      });
    }
    await service.registerInstallation(request.userId!, parsed.data.fid);
    return reply.code(200).send({ data: { registered: true } });
  });

  app.delete('/api/push/installations', async (request, reply) => {
    const parsed = installationSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Firebase Installation ID không hợp lệ.',
      });
    }
    await service.removeInstallation(request.userId!, parsed.data.fid);
    return reply.code(200).send({ data: { removed: true } });
  });
}
