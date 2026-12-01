import { publishBoardDetailChanges } from '../realtime/board-detail-changes.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  assignLabelSchema,
  boardIdParamSchema,
  boardLabelParamsSchema,
  cardIdParamSchema,
  cardLabelParamsSchema,
} from './label.schema.js';
import { LabelError, type createLabelService } from './label.service.js';

export interface LabelRoutesOptions {
  service: ReturnType<typeof createLabelService>;
}

const emptyQuerySchema = z.object({}).strict();

export async function labelRoutes(app: FastifyInstance, { service }: LabelRoutesOptions) {
  publishBoardDetailChanges(app, 'labels');
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Label routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new LabelError(401, 'UNAUTHENTICATED', 'Yêu cầu đăng nhập.');
    }
    const queryResult = emptyQuerySchema.safeParse(request.query);
    if (!queryResult.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Tham số truy vấn không hợp lệ.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof LabelError) {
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
      message: 'Đã xảy ra lỗi trong quá trình xử lý nhãn. Vui lòng thử lại sau.',
    });
  });

  // 1. GET /api/boards/:boardId/labels - Lấy danh sách nhãn của bảng
  app.get('/api/boards/:boardId/labels', async (request, reply) => {
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Mã bảng không hợp lệ.');
    }
    const labels = await service.getBoardLabels(request.userId, paramsParsed.data.boardId);
    return reply.code(200).send({ data: labels });
  });

  // 2. POST /api/boards/:boardId/labels - Tạo nhãn mới trong bảng
  app.post('/api/boards/:boardId/labels', async (request, reply) => {
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Mã bảng không hợp lệ.');
    }
    const label = await service.createLabel(request.userId, paramsParsed.data.boardId, request.body);
    return reply.code(201).send({ data: label });
  });

  // 3. PATCH /api/boards/:boardId/labels/:labelId - Sửa nhãn trong bảng
  app.patch('/api/boards/:boardId/labels/:labelId', async (request, reply) => {
    const paramsParsed = boardLabelParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Tham số đường dẫn không hợp lệ.');
    }
    const label = await service.updateLabel(
      request.userId,
      paramsParsed.data.boardId,
      paramsParsed.data.labelId,
      request.body,
    );
    return reply.code(200).send({ data: label });
  });

  // 4. DELETE /api/boards/:boardId/labels/:labelId - Xóa nhãn khỏi bảng
  app.delete('/api/boards/:boardId/labels/:labelId', async (request, reply) => {
    const paramsParsed = boardLabelParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Tham số đường dẫn không hợp lệ.');
    }
    await service.deleteLabel(
      request.userId,
      paramsParsed.data.boardId,
      paramsParsed.data.labelId,
    );
    return reply.code(200).send({ message: 'Đã xóa nhãn thành công.' });
  });

  // 5. GET /api/cards/:cardId/labels - Lấy danh sách nhãn gắn trên thẻ
  app.get('/api/cards/:cardId/labels', async (request, reply) => {
    const paramsParsed = cardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    }
    const labels = await service.getCardLabels(request.userId, paramsParsed.data.cardId);
    return reply.code(200).send({ data: labels });
  });

  // 6. POST /api/cards/:cardId/labels - Gán nhãn vào thẻ
  app.post('/api/cards/:cardId/labels', async (request, reply) => {
    const paramsParsed = cardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    }
    const bodyParsed = assignLabelSchema.safeParse(request.body);
    if (!bodyParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Mã nhãn không hợp lệ.');
    }
    const labels = await service.assignLabelToCard(
      request.userId,
      paramsParsed.data.cardId,
      bodyParsed.data.labelId,
    );
    return reply.code(200).send({ data: labels });
  });

  // 7. DELETE /api/cards/:cardId/labels/:labelId - Gỡ nhãn khỏi thẻ
  app.delete('/api/cards/:cardId/labels/:labelId', async (request, reply) => {
    const paramsParsed = cardLabelParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new LabelError(400, 'VALIDATION_ERROR', 'Tham số đường dẫn không hợp lệ.');
    }
    await service.unassignLabelFromCard(
      request.userId,
      paramsParsed.data.cardId,
      paramsParsed.data.labelId,
    );
    return reply.code(200).send({ message: 'Đã gỡ nhãn khỏi thẻ thành công.' });
  });
}

