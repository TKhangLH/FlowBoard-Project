import { publishCatalogChanges } from '../realtime/catalog-changes.js';
import { extractClientId } from '../realtime/board-realtime.js';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BoardRepository } from '../boards/board.repository.js';
import type { WorkspaceRepository } from '../repository.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { BoardError, BOARD_MESSAGE, createBoardService } from '../boards/board.service.js';

const createBoardSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
}).strict();

const boardIdParamSchema = z.object({
  boardId: z.string().uuid(),
}).strict();

const listBoardsQuerySchema = z.object({
  archived: z.enum(['true', 'false']).optional(),
}).strict();

declare module 'fastify' {
  interface FastifyRequest { userId: string | null }
}

async function workspaceMemberGuard(
  request: FastifyRequest,
  reply: FastifyReply,
  workspaceRepo: WorkspaceRepository,
  workspaceId: string,
): Promise<{ userId: string; workspaceId: string } | null> {
  const userId = request.userId;
  if (!userId) {
    reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    return null;
  }
  const role = await workspaceRepo.getMemberRole(workspaceId, userId);
  if (!role) {
    reply.code(403).send({ message: 'Bạn không phải thành viên của Workspace này.' });
    return null;
  }
  return { userId, workspaceId };
}

export async function boardRoutes(
  fastify: FastifyInstance,
  options: { repo: BoardRepository; workspaceRepo: WorkspaceRepository },
) {
  const { repo: boardRepo, workspaceRepo } = options;
  const service = createBoardService(boardRepo, workspaceRepo);

  publishCatalogChanges(fastify);
  fastify.addHook('onRequest', fastify.authenticate);

  // Tạo board mới trong Workspace (tự động gán người tạo là Admin)
  fastify.post('/api/workspaces/:workspaceId/boards', async (request, reply) => {
    const params = request.params as { workspaceId: string };
    const member = await workspaceMemberGuard(request, reply, workspaceRepo, params.workspaceId);
    if (!member) return;

    const parsed = createBoardSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: 'Dữ liệu không hợp lệ',
        errors: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const { board } = await service.createBoard({
        workspaceId: member.workspaceId,
        userId: member.userId,
        name: parsed.data.name,
        description: parsed.data.description,
      });
      return reply.status(201).send({
        message: 'Tạo bảng thành công',
        data: { ...board, role: 'Admin' },
      });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: BOARD_MESSAGE.SYSTEM });
    }
  });

  // Lấy danh sách board của Workspace (mặc định archived=false; truyền ?archived=true để xem Board đã lưu trữ)
  fastify.get('/api/workspaces/:workspaceId/boards', async (request, reply) => {
    const params = request.params as { workspaceId: string };
    const member = await workspaceMemberGuard(request, reply, workspaceRepo, params.workspaceId);
    if (!member) return;

    const queryParsed = listBoardsQuerySchema.safeParse(request.query ?? {});
    if (!queryParsed.success) {
      return reply.status(400).send({ message: 'Tham số truy vấn không hợp lệ' });
    }

    try {
      const archived = queryParsed.data.archived === 'true';
      const boards = await service.listBoards({
        workspaceId: member.workspaceId,
        userId: member.userId,
        archived,
      });
      return reply.status(200).send({ message: 'Lấy danh sách bảng thành công', data: boards });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Lấy chi tiết một Board (chặn Board đã lưu trữ theo BDD Scenario 2)
  fastify.get('/api/boards/:boardId', async (request, reply) => {
    if (!request.userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ message: 'Mã bảng không hợp lệ.' });
    }

    try {
      const board = await service.getBoard({
        boardId: paramsParsed.data.boardId,
        userId: request.userId,
      });
      return reply.status(200).send({ message: 'Lấy thông tin bảng thành công', data: board });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // PBI-040: Admin lưu trữ Board
  fastify.patch('/api/boards/:boardId/archive', async (request, reply) => {
    if (!request.userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ message: 'Mã bảng không hợp lệ.' });
    }

    try {
      const { board, activity } = await service.archiveBoard({
        boardId: paramsParsed.data.boardId,
        userId: request.userId,
      });
      fastify.boardRealtime?.publish({ type: 'board:archived', boardId: paramsParsed.data.boardId,
        actorUserId: request.userId, clientId: extractClientId(request.headers), payload: {} });
      return reply.status(200).send({
        message: activity,
        data: { ...board, activity },
      });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: BOARD_MESSAGE.ARCHIVE_SYSTEM });
    }
  });

  // PBI-040: Admin khôi phục Board đã lưu trữ
  fastify.patch('/api/boards/:boardId/restore', async (request, reply) => {
    if (!request.userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ message: 'Mã bảng không hợp lệ.' });
    }

    try {
      const { board, activity } = await service.restoreBoard({
        boardId: paramsParsed.data.boardId,
        userId: request.userId,
      });
      fastify.boardRealtime?.publish({ type: 'board:restored', boardId: paramsParsed.data.boardId,
        actorUserId: request.userId, clientId: extractClientId(request.headers), payload: {} });
      return reply.status(200).send({
        message: activity,
        data: { ...board, activity },
      });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: BOARD_MESSAGE.ARCHIVE_SYSTEM });
    }
  });

  // PBI-040: Admin xóa vĩnh viễn Board (cascade lists, cards, comments)
  fastify.delete('/api/boards/:boardId', async (request, reply) => {
    if (!request.userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const paramsParsed = boardIdParamSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({ message: 'Mã bảng không hợp lệ.' });
    }

    try {
      const { boardId, activity } = await service.deleteBoard({
        boardId: paramsParsed.data.boardId,
        userId: request.userId,
      });
      fastify.boardRealtime?.publish({ type: 'board:deleted', boardId: paramsParsed.data.boardId,
        actorUserId: request.userId, clientId: extractClientId(request.headers), payload: {} });
      return reply.status(200).send({
        message: activity,
        data: { id: boardId, deleted: true, activity },
      });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: BOARD_MESSAGE.ARCHIVE_SYSTEM });
    }
  });
}
