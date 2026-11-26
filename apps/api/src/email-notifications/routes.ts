import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { EmailNotificationService } from './contracts.js';

const updatePreferencesSchema = z
  .object({
    cardAssigned: z.boolean().optional(),
    cardComment: z.boolean().optional(),
    commentMention: z.boolean().optional(),
    dueSoon: z.boolean().optional(),
  })
  .strict()
  .refine(
    data =>
      data.cardAssigned !== undefined
      || data.cardComment !== undefined
      || data.commentMention !== undefined
      || data.dueSoon !== undefined,
    { message: 'Vui lòng cung cấp ít nhất một tùy chọn thông báo email để cập nhật.' },
  );

export interface EmailNotificationRoutesOptions {
  service: EmailNotificationService;
}

export async function emailNotificationRoutes(
  app: FastifyInstance,
  { service }: EmailNotificationRoutesOptions,
) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Email notification routes require existing authentication decorator');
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

  const handleGet = async (userId: string) => {
    const data = await service.getPreferences(userId);
    return { data };
  };

  const handlePatch = async (userId: string, body: unknown) => {
    const parsed = updatePreferencesSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        statusCode: 400 as const,
        payload: {
          code: 'VALIDATION_ERROR',
          message: issue?.message ?? 'Dữ liệu cài đặt thông báo email không hợp lệ.',
        },
      };
    }

    const data = await service.updatePreferences(userId, parsed.data);
    return {
      statusCode: 200 as const,
      payload: {
        data,
        message: 'Cập nhật cài đặt thông báo email thành công',
      },
    };
  };

  for (const path of ['/api/users/me/notification-settings', '/api/users/me/email-notifications']) {
    app.get(path, async (request, reply) => {
      const result = await handleGet(request.userId!);
      return reply.code(200).send(result);
    });

    app.patch(path, async (request, reply) => {
      const result = await handlePatch(request.userId!, request.body);
      return reply.code(result.statusCode).send(result.payload);
    });
  }
}
