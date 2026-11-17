import type { FastifyInstance } from 'fastify';
import { activityCardParamsSchema, activityQuerySchema } from './activity.schema.js';
import { ActivityError, type createActivityService } from './activity.service.js';

export interface ActivityRoutesOptions {
  service: ReturnType<typeof createActivityService>;
}

export async function activityRoutes(app: FastifyInstance, { service }: ActivityRoutesOptions) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Activity routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new ActivityError(401, 'UNAUTHENTICATED', 'Yêu cầu đăng nhập.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ActivityError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
      });
    }

    const status = (error as { statusCode?: number; status?: number }).statusCode
      ?? (error as { statusCode?: number; status?: number }).status;

    if (status === 400 || status === 413 || status === 415) {
      return reply.code(status).send({ code: 'INVALID_REQUEST', message: 'Yêu cầu không hợp lệ.' });
    }

    return reply.code(500).send({
      code: 'INTERNAL_ERROR',
      message: 'Đã xảy ra lỗi trong quá trình xử lý nhật ký hoạt động. Vui lòng thử lại sau.',
    });
  });

  // GET /api/cards/:cardId/activities - Lấy danh sách nhật ký hoạt động của thẻ
  app.get('/api/cards/:cardId/activities', async (request, reply) => {
    const paramsParsed = activityCardParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new ActivityError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    }

    const queryParsed = activityQuerySchema.safeParse(request.query);
    if (!queryParsed.success) {
      throw new ActivityError(400, 'VALIDATION_ERROR', 'Tham số truy vấn không hợp lệ.');
    }

    const activities = await service.getCardActivities(
      { userId: request.userId! },
      paramsParsed.data.cardId,
      queryParsed.data.limit,
    );

    return reply.code(200).send({ data: activities });
  });
}

