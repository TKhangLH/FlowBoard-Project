import type { BoardRoleReader } from '../authorization/contracts.js';
import { canBoardAction } from '../authorization/policy.js';
import { publishViewChanges } from '../realtime/catalog-changes.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { BoardViewConfigRepository } from '../boards/view-configs.contracts.js';

const ALLOWED_VIEW_TYPES = ['kanban', 'table', 'list', 'calendar'] as const;

const boardIdParamsSchema = z.object({
  boardId: z.string().min(1, 'Mã board không được để trống'),
});

const viewTypeParamsSchema = z.object({
  boardId: z.string().min(1, 'Mã board không được để trống'),
  viewTypeId: z.string().refine(
    (val) => ALLOWED_VIEW_TYPES.includes(val as (typeof ALLOWED_VIEW_TYPES)[number]),
    {
      message: `Loại view không hợp lệ. Các loại hợp lệ: ${ALLOWED_VIEW_TYPES.join(', ')}`,
    },
  ),
});

const upsertViewConfigBodySchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  isLastActive: z.boolean().optional(),
});

export interface BoardViewsRoutesOptions {
  repo: BoardViewConfigRepository;
  roles?: BoardRoleReader;
}

export async function boardViewsRoutes(
  app: FastifyInstance,
  options: BoardViewsRoutesOptions,
) {
  const { repo } = options;

  publishViewChanges(app);
  if (app.hasDecorator('authenticate')) {
    app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      await app.authenticate(request, reply);
    });
  }

  app.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.userId) {
      return reply.code(401).send({
        code: 'UNAUTHENTICATED',
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      });
    }
  });

  if (options.roles) {
    const roles = options.roles;
    app.addHook('preHandler', async (request, reply) => {
      const boardId = z.uuid().safeParse((request.params as { boardId?: string }).boardId);
      if (!boardId.success) return reply.code(400).send({ code: 'VALIDATION_ERROR' });
      const membership = await roles.findRole({ userId: request.userId!, boardId: boardId.data.toLowerCase() });
      if (!membership || !canBoardAction(membership.role, 'board.read')) {
        return reply.code(403).send({ code: 'FORBIDDEN' });
      }
    });
  }

  // 1. GET /api/boards/:boardId/view-configs
  app.get('/api/boards/:boardId/view-configs', async (request, reply) => {
    const paramsParsed = boardIdParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: paramsParsed.error.issues[0]?.message ?? 'Tham số không hợp lệ.',
      });
    }

    const userId = request.userId!;
    const { boardId } = paramsParsed.data;

    const configs = await repo.listByBoardAndUser(boardId, userId);
    return { data: configs };
  });

  // 2. PUT /api/boards/:boardId/view-configs/:viewTypeId
  app.put('/api/boards/:boardId/view-configs/:viewTypeId', async (request, reply) => {
    const paramsParsed = viewTypeParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: paramsParsed.error.issues[0]?.message ?? 'Tham số đường dẫn không hợp lệ.',
      });
    }

    const bodyParsed = upsertViewConfigBodySchema.safeParse(request.body);
    if (!bodyParsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: bodyParsed.error.issues[0]?.message ?? 'Dữ liệu cấu hình không hợp lệ.',
      });
    }

    const userId = request.userId!;
    const { boardId, viewTypeId } = paramsParsed.data;
    const { settings, isLastActive } = bodyParsed.data;

    const updated = await repo.upsert(boardId, userId, viewTypeId, {
      settings,
      isLastActive,
    });

    return { data: updated };
  });

  // 3. DELETE /api/boards/:boardId/view-configs/:viewTypeId
  app.delete('/api/boards/:boardId/view-configs/:viewTypeId', async (request, reply) => {
    const paramsParsed = viewTypeParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: paramsParsed.error.issues[0]?.message ?? 'Tham số đường dẫn không hợp lệ.',
      });
    }

    const userId = request.userId!;
    const { boardId, viewTypeId } = paramsParsed.data;

    const deleted = await repo.delete(boardId, userId, viewTypeId);
    return {
      data: {
        success: true,
        deleted,
      },
    };
  });
}
