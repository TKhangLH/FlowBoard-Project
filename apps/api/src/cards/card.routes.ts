import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { createActivityService } from '../activities/activity.service.js';
import { BoardAuthorizationError } from '../authorization/service.js';
import { extractClientId, type BoardRealtimeHub } from '../realtime/board-realtime.js';
import type { CardDto } from './card.contracts.js';
import {
  cardArchiveBodySchema,
  cardCopyBodySchema,
  cardCreateBodySchema,
  cardCreateParamsSchema,
  cardDueDateBodySchema,
  cardIdParamSchema,
  cardMoveBodySchema,
  cardMoveParamsSchema,
  cardUpdateBodySchema,
} from './card.schema.js';
import { CardCreateError, type createCardService } from './card.service.js';
import { CardMoveError } from './card.contracts.js';
import {
  cardListParamsSchema,
  cardListQuerySchema,
  type createArchivedItemsReader,
  type createCardListReader,
} from './card-list.js';

export interface CardRoutesOptions {
  service: Omit<ReturnType<typeof createCardService<string>>, 'copy'>
    & Partial<Pick<ReturnType<typeof createCardService<string>>, 'copy'>>;
  activityService?: ReturnType<typeof createActivityService>;
  boardRealtime?: BoardRealtimeHub;
  readCards?: ReturnType<typeof createCardListReader>;
  readArchivedItems?: ReturnType<typeof createArchivedItemsReader>;
}

const emptyQuerySchema = z.object({}).strict();
const cardListPath = '/api/boards/:boardId/cards';

export async function cardRoutes(app: FastifyInstance, { service, activityService, boardRealtime, readCards, readArchivedItems }: CardRoutesOptions) {
  const resolveBoardIdForCard = async (cardId: string): Promise<string | null> => {
    if (boardRealtime) {
      const found = await boardRealtime.findBoardIdByCardId(cardId);
      if (found) return found;
    }
    if (activityService) {
      try {
        const card = await activityService.findCard(cardId);
        if (card?.boardId) return card.boardId;
      } catch {
        // Non-blocking
      }
    }
    return null;
  };
  if (!app.hasDecorator('authenticate')) {
    throw new Error('Card routes require existing authentication decorator');
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  app.addHook('preHandler', async request => {
    if (!request.userId) {
      throw new BoardAuthorizationError(401);
    }
    if (request.routeOptions.url === cardListPath) return;
    const queryResult = emptyQuerySchema.safeParse(request.query);
    if (!queryResult.success) {
      throw new CardCreateError(400, 'VALIDATION_ERROR', 'Dữ liệu thẻ không hợp lệ.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CardMoveError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
      });
    }

    if (error instanceof CardCreateError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
      });
    }

    if (error instanceof BoardAuthorizationError) {
      if (error.statusCode === 401) {
        return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Yêu cầu đăng nhập.' });
      }
      if (error.statusCode === 403) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: error.message === 'Board này đã được lưu trữ'
            ? error.message
            : 'Không đủ quyền thực hiện thao tác.',
        });
      }
      return reply.code(503).send({ code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời không khả dụng.' });
    }

    const status = (error as { statusCode?: number; status?: number }).statusCode
      ?? (error as { statusCode?: number; status?: number }).status;

    if (status === 400 || status === 413 || status === 415) {
      return reply.code(status).send({ code: 'INVALID_REQUEST', message: 'Yêu cầu không hợp lệ.' });
    }

    const isMove = request.url.includes('/move');
    const isDueDate = request.url.includes('/due-date');
    const isArchive = request.url.includes('/archive') || request.url.includes('/restore');
    const isPatch = request.method === 'PATCH';
    const hasSortBy = typeof (request.query as Record<string, unknown> | undefined)?.sortBy === 'string';
    return reply.code(500).send({
      code: 'INTERNAL_ERROR',
      message: request.routeOptions.url === cardListPath
        ? (hasSortBy
          ? 'Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau.'
          : 'Đã xảy ra lỗi khi tải danh sách thẻ. Vui lòng thử lại sau.')
        : request.method === 'DELETE'
        ? 'Không thể xóa thẻ. Vui lòng thử lại sau.'
        : isArchive
        ? 'Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.'
        : isMove
        ? 'Đã xảy ra lỗi trong quá trình di chuyển thẻ. Vui lòng thử lại sau.'
        : (isDueDate
          ? 'Đã xảy ra lỗi trong quá trình cập nhật hạn chót. Vui lòng thử lại sau.'
          : (isPatch
            ? 'Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.'
            : 'Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau.')),
    });
  });

  if (readCards) {
    app.get(cardListPath, async request => {
      const params = cardListParamsSchema.safeParse(request.params);
      const query = cardListQuerySchema.safeParse(request.query);
      if (!params.success || !query.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'Tham số danh sách thẻ không hợp lệ.');
      }
      return readCards(request.userId!, params.data.boardId.toLowerCase(), query.data);
    });
  }

  if (readArchivedItems) {
    app.get('/api/boards/:boardId/archived', async request => {
      const params = cardListParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã bảng không hợp lệ.');
      }
      const data = await readArchivedItems(request.userId!, params.data.boardId.toLowerCase());
      return { data };
    });
  }

  app.post('/api/cards/:id/copy', async (request, reply) => {
    const params = cardIdParamSchema.safeParse(request.params);
    const body = cardCopyBodySchema.safeParse(request.body);
    if (!params.success || !body.success) throw new CardCreateError(400, 'VALIDATION_ERROR', 'Tên hoặc vị trí sao chép không hợp lệ.');
    if (!service.copy) throw new CardCreateError(503, 'INTERNAL_ERROR', 'Chưa thể sao chép thẻ.');
    const { card, labelIds } = await service.copy({ userId: request.userId! }, { ...body.data, id: params.data.id });
    const dto: CardDto<string> = { ...card, dueDate: card.dueDate?.toISOString() ?? null,
      createdAt: card.createdAt.toISOString(), updatedAt: card.updatedAt.toISOString() };
    try {
      await activityService?.logCardCreated(card.id, request.userId!, undefined, card.title, card.createdAt);
    } catch {
      // Activity logging is independent of card creation.
    }
    boardRealtime?.publish({ type: 'card:created', boardId: body.data.boardId, actorUserId: request.userId!,
      clientId: extractClientId(request.headers), payload: { card: { ...dto, labelIds } } });
    return reply.code(201).send({ data: { ...dto, labelIds } });
  });

  app.post('/api/boards/:boardId/lists/:listId/cards', async (request, reply) => {
    const paramsParsed = cardCreateParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new CardCreateError(400, 'VALIDATION_ERROR', 'Dữ liệu thẻ không hợp lệ.');
    }

    const bodyParsed = cardCreateBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const customIssue = bodyParsed.error.issues.find(issue => issue.path[0] === 'title' && issue.code === 'custom');
      throw new CardCreateError(400, 'VALIDATION_ERROR', customIssue?.message ?? 'Dữ liệu thẻ không hợp lệ.');
    }

    const record = await service.create(
      { userId: request.userId! },
      {
        boardId: paramsParsed.data.boardId,
        listId: paramsParsed.data.listId,
        title: bodyParsed.data.title,
      },
    );

    if (activityService) {
      try {
        await activityService.logCardCreated(
          record.id,
          request.userId!,
          undefined,
          record.title,
          record.createdAt,
        );
      } catch {
        // Logging should not block card creation
      }
    }

    const dto: CardDto<string> = {
      id: record.id,
      listId: record.listId,
      title: record.title,
      position: record.position,
      dueDate: record.dueDate ? record.dueDate.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };

    boardRealtime?.publish({
      type: 'card:created',
      boardId: paramsParsed.data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { card: dto },
    });

    return reply.code(201).send({ data: dto });
  });

  app.patch('/api/cards/:id', async (request, reply) => {
    const paramsParsed = cardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new CardCreateError(400, 'VALIDATION_ERROR', 'Dữ liệu thẻ không hợp lệ.');
    }

    const bodyParsed = cardUpdateBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const customIssue = bodyParsed.error.issues.find(issue => issue.path[0] === 'title' && issue.code === 'custom');
      throw new CardCreateError(400, 'VALIDATION_ERROR', customIssue?.message ?? 'Dữ liệu thẻ không hợp lệ.');
    }

    let oldTitle: string | undefined;
    if (activityService) {
      try {
        const existing = await activityService.findCard(paramsParsed.data.id);
        oldTitle = existing?.title;
      } catch {
        // Non-blocking
      }
    }

    const record = 'title' in bodyParsed.data
      ? await service.updateTitle(
          { userId: request.userId! },
          { id: paramsParsed.data.id, title: bodyParsed.data.title },
        )
      : await service.updateDescription(
          { userId: request.userId! },
          { id: paramsParsed.data.id, description: bodyParsed.data.description },
        );

    if (activityService && oldTitle && oldTitle !== record.title) {
      try {
        await activityService.logCardRenamed(
          record.id,
          request.userId!,
          undefined,
          oldTitle,
          record.title,
          record.updatedAt,
        );
      } catch {
        // Non-blocking
      }
    }

    const dto: CardDto<string> = {
      id: record.id,
      listId: record.listId,
      title: record.title,
      description: record.description ?? null,
      position: record.position,
      dueDate: record.dueDate ? record.dueDate.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };

    if (boardRealtime) {
      const boardId = await resolveBoardIdForCard(record.id);
      if (boardId) {
        boardRealtime.publish({
          type: 'card:updated',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: { card: dto },
        });
      }
    }

    return reply.code(200).send({ data: dto });
  });

  app.patch('/api/cards/:id/move', async (request, reply) => {
    const paramsParsed = cardMoveParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new CardMoveError(400, 'VALIDATION_ERROR', 'Dữ liệu thẻ không hợp lệ.');
    }

    const bodyParsed = cardMoveBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const listIdIssue = bodyParsed.error.issues.find(issue =>
        issue.path.includes('targetListId') || issue.path.includes('listId'));
      if (listIdIssue) {
        throw new CardMoveError(400, 'VALIDATION_ERROR', listIdIssue.message);
      }
      const prevNextIssue = bodyParsed.error.issues.find(issue =>
        issue.path.includes('nextKey') || issue.path.includes('prevKey'));
      if (prevNextIssue) {
        throw new CardMoveError(400, 'VALIDATION_ERROR', prevNextIssue.message);
      }
      throw new CardMoveError(400, 'VALIDATION_ERROR', 'Dữ liệu di chuyển thẻ không hợp lệ.');
    }

    let oldCard: { title: string; listId: string } | undefined;
    let fromListTitle: string | undefined;
    let toListTitle: string | undefined;

    if (activityService) {
      try {
        const existing = await activityService.findCard(paramsParsed.data.id);
        if (existing) {
          oldCard = { title: existing.title, listId: existing.listId ?? '' };
          fromListTitle = (await activityService.findListTitle(existing.listId ?? '')) ?? undefined;
          const targetId = bodyParsed.data.targetListId ?? bodyParsed.data.listId!;
          toListTitle = (await activityService.findListTitle(targetId)) ?? undefined;
        }
      } catch {
        // Non-blocking
      }
    }

    const record = await service.move(
      { userId: request.userId! },
      {
        id: paramsParsed.data.id,
        ...bodyParsed.data,
      },
    );

    if (activityService && oldCard && fromListTitle && toListTitle && oldCard.listId !== record.listId) {
      try {
        await activityService.logCardMoved(
          record.id,
          request.userId!,
          undefined,
          record.title,
          fromListTitle,
          toListTitle,
          record.updatedAt,
        );
      } catch {
        // Non-blocking
      }
    }

    const dto: CardDto<string> = {
      id: record.id,
      listId: record.listId,
      title: record.title,
      position: record.position,
      dueDate: record.dueDate ? record.dueDate.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };

    if (boardRealtime) {
      const boardId = await resolveBoardIdForCard(record.id);
      if (boardId) {
        boardRealtime.publish({
          type: 'card:moved',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: {
            card: dto,
            ...(oldCard?.listId ? { fromListId: oldCard.listId } : {}),
            toListId: record.listId,
          },
        });
      }
    }

    return reply.code(200).send({ data: dto });
  });

  // --- PBI-017: Cập nhật hoặc xóa hạn chót (Due date) cho thẻ ---
  app.patch('/api/cards/:id/due-date', async (request, reply) => {
    const paramsParsed = cardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    }

    const bodyParsed = cardDueDateBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const issue = bodyParsed.error.issues.find(i => i.path.includes('dueDate'));
      throw new CardCreateError(400, 'VALIDATION_ERROR', issue?.message ?? 'Định dạng ngày giờ không hợp lệ.');
    }

    if (!service.updateDueDate) {
      throw new Error('updateDueDate is not implemented on service');
    }

    let cardTitle: string | undefined;
    if (activityService) {
      try {
        const existing = await activityService.findCard(paramsParsed.data.id);
        cardTitle = existing?.title;
      } catch {
        // Non-blocking
      }
    }

    const record = await service.updateDueDate(
      { userId: request.userId! },
      paramsParsed.data.id,
      bodyParsed.data.dueDate,
    );

    if (activityService && cardTitle && bodyParsed.data.dueDate) {
      try {
        const d = new Date(bodyParsed.data.dueDate);
        const day = String(d.getUTCDate()).padStart(2, '0');
        const month = String(d.getUTCMonth() + 1).padStart(2, '0');
        const year = d.getUTCFullYear();
        const formattedDate = `${day}/${month}/${year}`;
        await activityService.logCardDueDateUpdated(
          record.id,
          request.userId!,
          undefined,
          cardTitle,
          formattedDate,
          record.updatedAt,
        );
      } catch {
        // Non-blocking
      }
    }

    const dto: CardDto<string> = {
      id: record.id,
      listId: record.listId,
      title: record.title,
      position: record.position,
      dueDate: record.dueDate ? record.dueDate.toISOString() : null,
      isOverdue: record.isOverdue,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };

    if (boardRealtime) {
      const boardId = await resolveBoardIdForCard(record.id);
      if (boardId) {
        boardRealtime.publish({
          type: 'card:due_date_updated',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: { card: dto },
        });
      }
    }

    return reply.code(200).send({ data: dto });
  });

  // --- PBI-035: Lưu trữ (Archive) / Khôi phục (Restore) thẻ ---
  async function handleCardArchive(
    request: { params: unknown; body: unknown; headers: Record<string, unknown>; userId?: string | null },
    reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
    defaultArchived: boolean,
  ) {
    const paramsParsed = cardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    }

    let isArchived = defaultArchived;
    if (request.body !== undefined && request.body !== null) {
      const bodyParsed = cardArchiveBodySchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'Dữ liệu lưu trữ thẻ không hợp lệ.');
      }
      isArchived = bodyParsed.data.isArchived;
    }

    if (!service.setArchived) {
      throw new Error('setArchived is not implemented on service');
    }

    const record = await service.setArchived({ userId: request.userId! }, paramsParsed.data.id, isArchived);
    const archivedState = record.isArchived ?? isArchived;
    const dto: CardDto<string> = {
      id: record.id,
      listId: record.listId,
      title: record.title,
      position: record.position,
      dueDate: record.dueDate ? record.dueDate.toISOString() : null,
      isArchived: archivedState,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };

    if (boardRealtime) {
      const boardId = await resolveBoardIdForCard(record.id);
      if (boardId) {
        boardRealtime.publish({
          type: archivedState ? 'card:archived' : 'card:restored',
          boardId,
          actorUserId: request.userId!,
          clientId: extractClientId(request.headers),
          payload: { card: dto },
        });
      }
    }

    return reply.code(200).send({ data: dto });
  }

  app.delete('/api/cards/:id', async (request, reply) => {
    const params = cardIdParamSchema.safeParse(request.params);
    if (!params.success) throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
    const cardId = params.data.id;
    const boardId = await service.deleteArchived({ userId: request.userId! }, cardId);
    boardRealtime?.publish({
      type: 'card:deleted',
      boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { cardId },
    });
    return reply.code(200).send({ data: { id: cardId, deleted: true } });
  });

  app.patch('/api/cards/:id/archive', async (request, reply) => handleCardArchive(request, reply, true));
  app.patch('/api/cards/:id/restore', async (request, reply) => handleCardArchive(request, reply, false));
}
