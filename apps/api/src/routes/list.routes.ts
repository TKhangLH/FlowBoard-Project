import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { listBoardParamsSchema, listParamsSchema, listWriteBodySchema, listDeleteBodySchema } from '../services/list.schema.js';
import { ListError, type ListErrorCode, type createListService } from '../services/list.service.js';
import type { ListRecord } from '../repositories/list.repository.js';

export interface ListRoutesOptions { service: ReturnType<typeof createListService> }

// Fixed public messages: never serialize exception messages, SQL or driver details.
const domainErrors: Record<ListErrorCode, { status: number; message: string }> = {
  VALIDATION_ERROR: { status: 400, message: 'Dữ liệu danh sách không hợp lệ.' },
  UNAUTHENTICATED: { status: 401, message: 'Yêu cầu đăng nhập.' },
  BOARD_NOT_FOUND: { status: 404, message: 'Không tìm thấy bảng.' },
  LIST_NOT_FOUND: { status: 404, message: 'Không tìm thấy danh sách trong bảng.' },
  LIST_TITLE_EXISTS: { status: 409, message: 'Tên danh sách đã tồn tại trong bảng này.' },
  LIST_LIMIT_REACHED: { status: 409, message: 'Bảng đã đạt số lượng danh sách tối đa.' },
  LIST_NOT_EMPTY: { status: 409, message: 'Danh sách này đang chứa thẻ. Bạn có chắc chắn muốn xóa toàn bộ không?' },
  LIST_CARD_DELETION_NOT_IMPLEMENTED: { status: 501, message: 'Xóa danh sách có thẻ chưa được hỗ trợ.' },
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
    createdAt: list.createdAt.toISOString(), updatedAt: list.updatedAt.toISOString() };
}

/** Encapsulated plugin. Production registration waits for real service dependencies. */
export async function listRoutes(app: FastifyInstance, { service }: ListRoutesOptions) {
  if (!app.hasDecorator('authenticate')) throw new Error('List routes require existing authentication');
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });
  app.addHook('preHandler', async request => {
    if (!request.userId) throw new ListError(401, 'UNAUTHENTICATED', 'Missing actor');
    parse(emptyQuerySchema, request.query);
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ListError && Object.hasOwn(domainErrors, error.code)) {
      const publicError = domainErrors[error.code];
      const count = error.details?.cardCount;
      const details = error.code === 'LIST_NOT_EMPTY' && typeof count === 'number'
        && Number.isSafeInteger(count) && count >= 0 ? { cardCount: count } : undefined;
      return reply.code(publicError.status).send({ code: error.code, message: publicError.message,
        ...(details ? { details } : {}) });
    }
    // Temporary error boundary, not a permission decision. No import/copy of PBI-009.
    const status = (error as { statusCode?: number; status?: number }).statusCode
      ?? (error as { status?: number }).status;
    if (status === 401) return reply.code(401).send({ code: 'UNAUTHENTICATED', message: 'Yêu cầu đăng nhập.' });
    if (status === 403) return reply.code(403).send({ code: 'FORBIDDEN', message: 'Không đủ quyền thực hiện thao tác.' });
    if (status === 400 || status === 413 || status === 415) {
      return reply.code(status).send({ code: 'INVALID_REQUEST', message: 'Yêu cầu không hợp lệ.' });
    }
    return reply.code(503).send({ code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời không khả dụng.' });
  });
  app.post('/api/boards/:boardId/lists', async (request, reply) => {
    const params = parse(listBoardParamsSchema, request.params);
    const body = parse(listWriteBodySchema, request.body);
    const result = await service.create(request.userId, { ...body, ...params });
    return reply.code(201).send({ data: dto(result) });
  });
  app.patch('/api/boards/:boardId/lists/:listId', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    const body = parse(listWriteBodySchema, request.body);
    const result = await service.update(request.userId, { ...body, ...params });
    return reply.code(200).send({ data: dto(result) });
  });
  app.delete('/api/boards/:boardId/lists/:listId', async (request, reply) => {
    const params = parse(listParamsSchema, request.params);
    const body = parse(listDeleteBodySchema, request.body === undefined ? {} : request.body);
    await service.delete(request.userId, { ...body, ...params });
    return reply.code(204).send();
  });
}
