import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { InAppNotificationService } from './contracts.js';

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
  status: z.enum(['all', 'unread', 'read']).default('all'),
});

const idParamSchema = z.object({
  id: z.string().uuid('Mã thông báo không hợp lệ.'),
}).strict();

export interface InAppNotificationRoutesOptions {
  service: InAppNotificationService;
}

export async function notificationRoutes(
  app: FastifyInstance,
  { service }: InAppNotificationRoutesOptions,
) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Notification routes require existing authentication decorator');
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

  app.get('/api/notifications', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Tham số phân trang thông báo không hợp lệ.',
      });
    }
    const data = await service.listByUser(request.userId!, parsed.data);
    return reply.code(200).send({ data });
  });

  app.get('/api/notifications/unread-count', async (request, reply) => {
    const unreadCount = await service.countUnread(request.userId!);
    return reply.code(200).send({ data: { unreadCount } });
  });

  app.patch('/api/notifications/:id/read', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Mã thông báo không hợp lệ.',
      });
    }
    const updated = await service.markAsRead(request.userId!, params.data.id);
    if (!updated) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'Không tìm thấy thông báo.',
      });
    }
    return reply.code(200).send({
      data: updated,
      message: 'Đã đánh dấu thông báo là đã đọc.',
    });
  });

  app.delete('/api/notifications/:id', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Mã thông báo không hợp lệ.' });
    }
    // An absent notification and a notification owned by another user have the same response.
    await service.dismiss(request.userId!, params.data.id);
    return reply.code(200).send({ data: null });
  });

  app.patch('/api/notifications/read-all', async (request, reply) => {
    const data = await service.markAllAsRead(request.userId!);
    return reply.code(200).send({
      data,
      message: 'Đã đánh dấu tất cả thông báo là đã đọc.',
    });
  });
}
