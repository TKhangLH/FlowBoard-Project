import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  listArchiveBodySchema,
  listBoardParamsSchema,
  listParamsSchema,
  listWriteBodySchema,
  listDeleteBodySchema,
  listInlineEditBodySchema,
} from '../services/list.schema.js';
import { ListError, type ListErrorCode } from '../services/list.service.js';
import type { ListRecord } from '../repositories/list.repository.js';
import { extractClientId, type BoardRealtimeHub } from '../realtime/board-realtime.js';

export interface ListServiceLike {
  create(actorId: unknown, input: unknown): Promise<ListRecord>;
  update(actorId: unknown, input: unknown): Promise<ListRecord>;
  delete(actorId: unknown, input: unknown): Promise<unknown>;
  updateTitleById?(actorId: unknown, listId: unknown, title: unknown): Promise<ListRecord>;
  setArchived?(actorId: unknown, listId: unknown, isArchived: boolean, expectedBoardId?: unknown): Promise<ListRecord>;
}

export interface ListRoutesOptions {
  service: ListServiceLike;
  boardRealtime?: BoardRealtimeHub;
}

// Fixed public messages: never serialize exception messages, SQL or driver details.
const domainErrors: Record<ListErrorCode, { status: number; message: string }> = {
  VALIDATION_ERROR: { status: 400, message: 'Dữ liệu danh sách không hợp lệ.' },
  UNAUTHENTICATED: { status: 401, message: 'Yêu cầu đăng nhập.' },
  BOARD_NOT_FOUND: { status: 404, message: 'Không tìm thấy bảng.' },
  LIST_NOT_FOUND: { status: 404, message: 'Không tìm thấy danh sách trong bảng.' },
  LIST_TITLE_EXISTS: { status: 409, message: 'Tên danh sách đã tồn tại trong bảng này.' },
  LIST_LIMIT_REACHED: { status: 409, message: 'Bảng đã đạt số lượng danh sách tối đa.' },
  LIST_NOT_EMPTY: { status: 409, message: 'Danh sách này đang chứa thẻ. Cần xác nhận xóa toàn bộ danh sách và thẻ bên trong.' },
  LIST_POSITION_EXHAUSTED: { status: 409, message: 'Không thể cấp thứ tự danh sách mới.' },
};
const emptyQuerySchema = z.object({}).strict();
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ListError(400, 'VALIDATION_ERROR', 'Invalid input');
  return result.data;
}
function dto(list: ListRecord) {
  return { id: list.id, boardId: list.boardId, title: list.title, position: list.position,
    ...(list.isArchived !== undefined ? { isArchived: list.isArchived } : {}),
    createdAt: list.createdAt.toISOString(), updatedAt: list.updatedAt.toISOString() };
}

/** Encapsulated plugin. Production registration waits for real service dependencies. */
export async function listRoutes(app: FastifyInstance, { service, boardRealtime }: ListRoutesOptions) {
  if (!app.hasDecorator('authenticate')) throw new Error('List routes require existing authentication');
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });
  app.addHook('preHandler', async request => {
    if (!request.userId) throw new ListError(401, 'UNAUTHENTICATED', 'Missing actor');
    parse(emptyQuerySchema, request.query);
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ListError && Object.hasOwn(domainErrors, error.code)) {
      const publicError = domainErrors[error.code];
      const count = error.details?.cardCount;
      const details = error.code === 'LIST_NOT_EMPTY' && typeof count === 'number'
        && Number.isSafeInteger(count) && count >= 0 ? { cardCount: count } : undefined;
      let message = publicError.message;
      if (request.url.startsWith('/api/lists/')) {
        if (error.code === 'VALIDATION_ERROR') {
          message = error.message;
        } else if (error.code === 'LIST_NOT_FOUND') {
          message = 'Không tìm thấy danh sách.';
        }
      }
      return reply.code(publicError.status).send({ code: error.code, message,
        ...(details ? { details } : {}) });
    }
    // Temporary error boundary, not a permission decision. No import/copy of PBI-009.
    const status = (error as { statusCode?: number; status?: number }).statusCode
      ?? (error as { status?: number }).status;
    if (status === 401) return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Yêu cầu đăng nhập.' });
    if (status === 403) {
      const msg = (error as { message?: string }).message;
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: msg === 'Board này đã được lưu trữ' ? msg : 'Không đủ quyền thực hiện thao tác.',
      });
    }
    if (status === 400 || status === 413 || status === 415) {
      return reply.code(status).send({ code: 'INVALID_REQUEST', message: 'Yêu cầu không hợp lệ.' });
    }
    if (request.url.includes('/archive') || request.url.includes('/restore')) {
      return reply.code(500).send({
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi trong quá trình lưu trữ. Vui lòng thử lại sau.',
      });
    }
    if (request.url.startsWith('/api/lists/')) {
      return reply.code(500).send({
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.',
      });
    }
    return reply.code(503).send({ code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời không khả dụng.' });
  });
  app.post('/api/boards/:boardId/lists', async (request, reply) => {
    const params = parse(listBoardParamsSchema, request.params);
    const body = parse(listWriteBodySchema, request.body);
    const result = await service.create(request.userId, { ...body, ...params });
    const data = dto(result);
    boardRealtime?.publish({
      type: 'list:created',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(201).send({ data });
  });
  app.patch('/api/boards/:boardId/lists/:listId', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    const body = parse(listWriteBodySchema, request.body);
    const result = await service.update(request.userId, { ...body, ...params });
    const data = dto(result);
    boardRealtime?.publish({
      type: 'list:updated',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
  app.patch('/api/lists/:id', async (request, reply) => {
    const paramsParsed = z.object({ id: z.string().uuid() }).strict().safeParse(request.params);
    if (!paramsParsed.success) {
      throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
    }
    const bodyParsed = listInlineEditBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      const customIssue = bodyParsed.error.issues.find(i => i.code === 'custom');
      throw new ListError(400, 'VALIDATION_ERROR', customIssue?.message ?? 'Dữ liệu danh sách không hợp lệ.');
    }
    if (!service.updateTitleById) {
      throw new Error('updateTitleById is not implemented');
    }
    const result = await service.updateTitleById(request.userId, paramsParsed.data.id, bodyParsed.data.title);
    const data = dto(result);
    boardRealtime?.publish({
      type: 'list:updated',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
  app.delete('/api/boards/:boardId/lists/:listId', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    const body = parse(listDeleteBodySchema, request.body === undefined ? {} : request.body);
    await service.delete(request.userId, { ...body, ...params });
    boardRealtime?.publish({
      type: 'list:deleted',
      boardId: params.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { listId: params.listId, boardId: params.boardId },
    });
    return reply.code(200).send({ data: null });
  });
  app.patch('/api/lists/:id/archive', async (request, reply) => {
    const paramsParsed = z.object({ id: z.string().uuid() }).strict().safeParse(request.params);
    if (!paramsParsed.success) {
      throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
    }
    const body = parse(listArchiveBodySchema, request.body === undefined ? {} : request.body);
    if (!service.setArchived) throw new Error('setArchived is not implemented');
    const result = await service.setArchived(request.userId, paramsParsed.data.id, body.isArchived);
    const data = dto(result);
    boardRealtime?.publish({
      type: data.isArchived ? 'list:archived' : 'list:restored',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
  app.patch('/api/lists/:id/restore', async (request, reply) => {
    const paramsParsed = z.object({ id: z.string().uuid() }).strict().safeParse(request.params);
    if (!paramsParsed.success) {
      throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
    }
    parse(emptyQuerySchema, request.body === undefined ? {} : request.body);
    if (!service.setArchived) throw new Error('setArchived is not implemented');
    const result = await service.setArchived(request.userId, paramsParsed.data.id, false);
    const data = dto(result);
    boardRealtime?.publish({
      type: 'list:restored',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
  app.patch('/api/boards/:boardId/lists/:listId/archive', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    const body = parse(listArchiveBodySchema, request.body === undefined ? {} : request.body);
    if (!service.setArchived) throw new Error('setArchived is not implemented');
    const result = await service.setArchived(request.userId, params.listId, body.isArchived, params.boardId);
    const data = dto(result);
    boardRealtime?.publish({
      type: data.isArchived ? 'list:archived' : 'list:restored',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
  app.patch('/api/boards/:boardId/lists/:listId/restore', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    parse(emptyQuerySchema, request.body === undefined ? {} : request.body);
    if (!service.setArchived) throw new Error('setArchived is not implemented');
    const result = await service.setArchived(request.userId, params.listId, false, params.boardId);
    const data = dto(result);
    boardRealtime?.publish({
      type: 'list:restored',
      boardId: data.boardId,
      actorUserId: request.userId!,
      clientId: extractClientId(request.headers),
      payload: { list: data },
    });
    return reply.code(200).send({ data });
  });
}
