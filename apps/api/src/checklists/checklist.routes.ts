import { publishBoardDetailChanges } from '../realtime/board-detail-changes.js';
import type { FastifyInstance } from 'fastify';
import {
  ChecklistError,
  type ChecklistService,
} from './checklist.contracts.js';
import {
  cardChecklistsParamsSchema,
  checklistIdParamSchema,
  checklistItemIdParamSchema,
  createChecklistBodySchema,
  createChecklistItemBodySchema,
  createChecklistItemParamsSchema,
  updateChecklistBodySchema,
  updateChecklistItemBodySchema,
} from './checklist.schema.js';

export interface ChecklistRoutesOptions {
  service: ChecklistService;
}

export async function checklistRoutes(
  app: FastifyInstance,
  { service }: ChecklistRoutesOptions,
) {
  publishBoardDetailChanges(app, 'checklists');
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Checklist routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new ChecklistError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ChecklistError) {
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
      message: 'Đã xảy ra lỗi trong quá trình xử lý danh sách kiểm tra. Vui lòng thử lại sau.',
    });
  });

  // 1. GET /api/cards/:cardId/checklists
  app.get('/api/cards/:cardId/checklists', async (request, reply) => {
    const paramsParsed = cardChecklistsParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID thẻ không hợp lệ.');
    }

    const result = await service.getCardChecklists(
      { userId: request.userId! },
      paramsParsed.data.cardId,
    );

    return reply.code(200).send({ data: result });
  });

  // 2. POST /api/cards/:cardId/checklists
  app.post('/api/cards/:cardId/checklists', async (request, reply) => {
    const paramsParsed = cardChecklistsParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID thẻ không hợp lệ.');
    }

    const bodyParsed = createChecklistBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'Tiêu đề không hợp lệ.');
    }

    const result = await service.createChecklist(
      { userId: request.userId! },
      paramsParsed.data.cardId,
      bodyParsed.data.title,
    );

    return reply.code(201).send({ data: result });
  });

  // 3. PATCH /api/checklists/:id
  app.patch('/api/checklists/:id', async (request, reply) => {
    const paramsParsed = checklistIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID danh sách kiểm tra không hợp lệ.');
    }

    const bodyParsed = updateChecklistBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'Tiêu đề không hợp lệ.');
    }

    const result = await service.updateChecklist(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data.title,
    );

    return reply.code(200).send({ data: result });
  });

  // 4. DELETE /api/checklists/:id
  app.delete('/api/checklists/:id', async (request, reply) => {
    const paramsParsed = checklistIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID danh sách kiểm tra không hợp lệ.');
    }

    await service.deleteChecklist(
      { userId: request.userId! },
      paramsParsed.data.id,
    );

    return reply.code(200).send({
      data: { success: true },
      message: 'Đã xóa danh sách kiểm tra thành công.',
    });
  });

  // 5. POST /api/checklists/:checklistId/items
  app.post('/api/checklists/:checklistId/items', async (request, reply) => {
    const paramsParsed = createChecklistItemParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID danh sách kiểm tra không hợp lệ.');
    }

    const bodyParsed = createChecklistItemBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'Nội dung mục không hợp lệ.');
    }

    const result = await service.createChecklistItem(
      { userId: request.userId! },
      paramsParsed.data.checklistId,
      bodyParsed.data.content,
    );

    return reply.code(201).send({ data: result });
  });

  // 6. PATCH /api/checklist-items/:id
  app.patch('/api/checklist-items/:id', async (request, reply) => {
    const paramsParsed = checklistItemIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID mục kiểm tra không hợp lệ.');
    }

    const bodyParsed = updateChecklistItemBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu cập nhật không hợp lệ.');
    }

    const result = await service.updateChecklistItem(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data,
    );

    return reply.code(200).send({ data: result });
  });

  // 7. DELETE /api/checklist-items/:id
  app.delete('/api/checklist-items/:id', async (request, reply) => {
    const paramsParsed = checklistItemIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new ChecklistError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID mục kiểm tra không hợp lệ.');
    }

    const summary = await service.deleteChecklistItem(
      { userId: request.userId! },
      paramsParsed.data.id,
    );

    return reply.code(200).send({
      data: summary,
      message: 'Đã xóa mục kiểm tra thành công.',
    });
  });
}
