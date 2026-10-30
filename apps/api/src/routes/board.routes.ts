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

  // Lấy danh sách board của Workspace mà user có quyền xem, mới nhất trước
  fastify.get('/api/workspaces/:workspaceId/boards', async (request, reply) => {
    const params = request.params as { workspaceId: string };
    const member = await workspaceMemberGuard(request, reply, workspaceRepo, params.workspaceId);
    if (!member) return;

    try {
      const boards = await service.listBoards({ workspaceId: member.workspaceId, userId: member.userId });
      return reply.status(200).send({ message: 'Lấy danh sách bảng thành công', data: boards });
    } catch (err: any) {
      if (err instanceof BoardError) {
        return reply.code(err.statusCode).send({ message: err.message });
      }
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });
}
