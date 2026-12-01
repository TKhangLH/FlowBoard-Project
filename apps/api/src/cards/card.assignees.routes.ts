import { publishBoardDetailChanges } from '../realtime/board-detail-changes.js';
import type { FastifyInstance } from 'fastify';
import {
  CardAssigneeError,
  type CardAssigneeService,
} from './card.assignees.contracts.js';
import {
  boardAssignableMembersParamsSchema,
  cardAssigneeParamsSchema,
  cardAssigneesBodySchema,
  cardUnassignParamsSchema,
} from './card.assignees.schema.js';

import type { EmailNotificationService } from '../email-notifications/contracts.js';

export interface CardAssigneeRoutesOptions {
  service: CardAssigneeService;
  emailNotificationService?: EmailNotificationService;
}

export async function cardAssigneeRoutes(
  app: FastifyInstance,
  { service, emailNotificationService }: CardAssigneeRoutesOptions,
) {
  publishBoardDetailChanges(app, 'assignees');
  if (!app.hasDecorator('authenticate')) {
    throw new Error('CardAssignee routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new CardAssigneeError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CardAssigneeError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
      });
    }

    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({
        code: 'VALIDATION_ERROR',
        message: (error as Error).message || 'Dữ liệu không hợp lệ.',
      });
    }

    return reply.code(500).send({
      code: 'INTERNAL_ERROR',
      message: 'Đã xảy ra lỗi trong quá trình cập nhật thành viên phụ trách thẻ. Vui lòng thử lại sau.',
    });
  });

  app.get('/api/boards/:boardId/assignable-members', async (request, reply) => {
    const paramsParsed = boardAssignableMembersParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CardAssigneeError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu không hợp lệ.');
    }

    const members = await service.getAssignableMembers(
      { userId: request.userId! },
      paramsParsed.data.boardId,
    );

    return reply.code(200).send({ data: members });
  });

  app.post('/api/cards/:id/assignees', async (request, reply) => {
    const paramsParsed = cardAssigneeParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CardAssigneeError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu không hợp lệ.');
    }

    const bodyParsed = cardAssigneesBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new CardAssigneeError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu không hợp lệ.');
    }

    const result = await service.assign(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data.userIds,
    );

    if (emailNotificationService) {
      await emailNotificationService.notifyCardAssigned(
        paramsParsed.data.id,
        bodyParsed.data.userIds,
        request.userId!,
      );
    }

    return reply.code(200).send({ data: result });
  });

  app.delete('/api/cards/:id/assignees/:userId', async (request, reply) => {
    const paramsParsed = cardUnassignParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CardAssigneeError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu không hợp lệ.');
    }

    const result = await service.unassign(
      { userId: request.userId! },
      paramsParsed.data.id,
      paramsParsed.data.userId,
    );

    return reply.code(200).send({
      data: {
        success: true,
        ...result,
      },
      message: 'Đã hủy phân công thành viên khỏi thẻ.',

    });
  });
}
