import type { FastifyInstance } from 'fastify';
import {
  CommentError,
  type CommentService,
} from './comment.contracts.js';
import {
  cardCommentsParamsSchema,
  commentIdParamSchema,
  createCommentBodySchema,
  updateCommentBodySchema,
} from './comment.schema.js';

export interface CommentRoutesOptions {
  service: CommentService;
}

export async function commentRoutes(
  app: FastifyInstance,
  { service }: CommentRoutesOptions,
) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Comment routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new CommentError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CommentError) {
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
      message: 'Đã xảy ra lỗi trong quá trình xử lý bình luận. Vui lòng thử lại sau.',
    });
  });

  // 1. GET /api/cards/:cardId/comments - Lấy danh sách bình luận của thẻ
  app.get('/api/cards/:cardId/comments', async (request, reply) => {
    const paramsParsed = cardCommentsParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID thẻ không hợp lệ.');
    }

    const result = await service.getCardComments(
      { userId: request.userId! },
      paramsParsed.data.cardId,
    );

    return reply.code(200).send({ data: result });
  });

  // 2. POST /api/cards/:cardId/comments - Thêm bình luận vào thẻ
  app.post('/api/cards/:cardId/comments', async (request, reply) => {
    const paramsParsed = cardCommentsParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID thẻ không hợp lệ.');
    }

    const bodyParsed = createCommentBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'Nội dung bình luận không hợp lệ.');
    }

    const result = await service.createComment(
      { userId: request.userId! },
      paramsParsed.data.cardId,
      bodyParsed.data.content,
    );

    return reply.code(201).send({ data: result });
  });

  // 3. PATCH /api/comments/:id - Chỉnh sửa bình luận của chính mình
  app.patch('/api/comments/:id', async (request, reply) => {
    const paramsParsed = commentIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID bình luận không hợp lệ.');
    }

    const bodyParsed = updateCommentBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'Nội dung bình luận không hợp lệ.');
    }

    const result = await service.updateComment(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data.content,
    );

    return reply.code(200).send({ data: result });
  });

  // 4. DELETE /api/comments/:id - Xóa bình luận
  app.delete('/api/comments/:id', async (request, reply) => {
    const paramsParsed = commentIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID bình luận không hợp lệ.');
    }

    await service.deleteComment(
      { userId: request.userId! },
      paramsParsed.data.id,
    );

    return reply.code(200).send({
      data: { success: true },
      message: 'Đã xóa bình luận thành công.',
    });
  });
}
