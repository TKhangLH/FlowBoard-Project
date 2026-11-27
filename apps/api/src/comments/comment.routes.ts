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
  mentionQuerySchema,
} from './comment.schema.js';

import type { EmailNotificationService } from '../email-notifications/contracts.js';
import { notificationRecipients } from './mention.js';
import { extractClientId, type BoardRealtimeHub } from '../realtime/board-realtime.js';

export interface CommentRoutesOptions {
  service: CommentService;
  emailNotificationService?: EmailNotificationService;
  boardRealtime?: BoardRealtimeHub;
}

export async function commentRoutes(
  app: FastifyInstance,
  { service, emailNotificationService, boardRealtime }: CommentRoutesOptions,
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

  app.get('/api/cards/:cardId/mention-suggestions', async request => {
    const params = cardCommentsParamsSchema.safeParse(request.params);
    const query = mentionQuerySchema.safeParse(request.query);
    if (!params.success || !query.success) throw new CommentError(400, 'VALIDATION_ERROR', 'Tham số gợi ý mention không hợp lệ.');
    if (!service.getMentionSuggestions) throw new CommentError(500, 'INTERNAL_ERROR', 'Mention service chưa được cấu hình.');
    return { data: await service.getMentionSuggestions({ userId: request.userId! }, params.data.cardId, query.data.q) };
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
      bodyParsed.data.mentions,
    );

    if (emailNotificationService) {
      const mentionedUserIds = notificationRecipients(result.mentions ?? [], request.userId!);
      if (mentionedUserIds.length > 0) {
        await emailNotificationService.notifyCommentMention(
          paramsParsed.data.cardId,
          result.id,
          result.content,
          mentionedUserIds,
          request.userId!,
        );
      }

      await emailNotificationService.notifyCardComment(
        paramsParsed.data.cardId,
        result.id,
        result.content,
        request.userId!,
        mentionedUserIds,
      );
    }

    if (boardRealtime) {
      const boardId = await boardRealtime.findBoardIdByCardId(paramsParsed.data.cardId);
      if (boardId) {
        boardRealtime.publish({
          type: 'comment:created',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: { cardId: paramsParsed.data.cardId, comment: result },
        });
      }
    }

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

    const { newMentionUserIds, ...result } = await service.updateComment(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data.content,
      bodyParsed.data.mentions,
    );

    if (emailNotificationService && newMentionUserIds.length > 0) {
      await emailNotificationService.notifyCommentMention(
        result.cardId, result.id, result.content, newMentionUserIds, request.userId!,
      );
    }

    if (boardRealtime) {
      const boardId = await boardRealtime.findBoardIdByCardId(result.cardId);
      if (boardId) {
        boardRealtime.publish({
          type: 'comment:updated',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: { cardId: result.cardId, comment: result },
        });
      }
    }

    return reply.code(200).send({ data: result });
  });

  // 4. DELETE /api/comments/:id - Xóa bình luận
  app.delete('/api/comments/:id', async (request, reply) => {
    const paramsParsed = commentIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      const issue = paramsParsed.error.issues[0];
      throw new CommentError(400, 'VALIDATION_ERROR', issue?.message ?? 'ID bình luận không hợp lệ.');
    }

    const commentBoardInfo = boardRealtime
      ? await boardRealtime.findBoardIdByCommentId(paramsParsed.data.id)
      : null;

    await service.deleteComment(
      { userId: request.userId! },
      paramsParsed.data.id,
    );

    if (boardRealtime && commentBoardInfo) {
      boardRealtime.publish({
        type: 'comment:deleted',
        boardId: commentBoardInfo.boardId,
        actorUserId: request.userId!,
        clientId: extractClientId(request.headers),
        payload: { commentId: paramsParsed.data.id, cardId: commentBoardInfo.cardId },
      });
    }

    return reply.code(200).send({
      data: { success: true },
      message: 'Đã xóa bình luận thành công.',
    });
  });
}
