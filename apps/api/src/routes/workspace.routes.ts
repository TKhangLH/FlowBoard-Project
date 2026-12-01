import { publishCatalogChanges } from '../realtime/catalog-changes.js';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { WorkspaceRepository, Role } from '../repository.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

const createWorkspaceSchema = z.object({
  name: z.string()
    .min(1, 'Tên Workspace không được để trống')
    .regex(/^[a-zA-Z0-9\s_À-ỹ]+$/, 'Tên Workspace không được chứa ký tự đặc biệt'),
  slug: z.string()
    .min(1, 'Slug không được để trống')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ chấp dấu chữ thường, số và dấu gạch nối'),
  description: z.string().optional(),
});

const updateWorkspaceSchema = z.object({
  name: z.string()
    .min(1, 'Tên Workspace không được để trống')
    .regex(/^[a-zA-Z0-9\s_À-ỹ]+$/, 'Tên Workspace không được chứa ký tự đặc biệt')
    .optional(),
  description: z.string().optional(),
});

const addMemberSchema = z.object({
  userId: z.string().uuid('ID người dùng không hợp lệ'),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER']).default('MEMBER'),
});

const updateRoleSchema = z.object({
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER']),
});

declare module 'fastify' {
  interface FastifyRequest { userId: string | null }
}

async function requireMember(
  request: FastifyRequest,
  reply: FastifyReply,
  repo: WorkspaceRepository,
): Promise<{ workspaceId: string; role: Role } | null> {
  const workspaceId = (request.params as { id: string }).id;
  const userId = request.userId;
  if (!userId) {
    reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    return null;
  }
  const role = await repo.getMemberRole(workspaceId, userId);
  if (!role) {
    reply.code(403).send({ message: 'Bạn không phải thành viên của Workspace này.' });
    return null;
  }
  return { workspaceId, role };
}

export async function workspaceRoutes(fastify: FastifyInstance, options: { repo: WorkspaceRepository }) {
  const { repo } = options;
  publishCatalogChanges(fastify);
  fastify.addHook('onRequest', fastify.authenticate);
  // Tạo workspace (tự động gán OWNER cho người tạo)
  fastify.post('/api/workspaces', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const parsed = createWorkspaceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: 'Dữ liệu không hợp lệ',
        errors: parsed.error.flatten().fieldErrors,
      });
    }
    try {
      const workspace = await repo.createWorkspace(parsed.data, userId);
      return reply.status(201).send({ message: 'Tạo Workspace thành công', data: workspace });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Danh sách workspace mà user tham gia
  fastify.get('/api/workspaces', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    try {
      const workspaces = await repo.listWorkspacesByUser(userId);
      return reply.status(200).send({ message: 'Lấy danh sách Workspace thành công', data: workspaces });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Chi tiết workspace
  fastify.get('/api/workspaces/:id', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    try {
      const ws = await repo.getWorkspaceById(member.workspaceId, userId);
      if (!ws) {
        return reply.code(404).send({ message: 'Không tìm thấy Workspace.' });
      }
      return reply.status(200).send({ message: 'Lấy thông tin Workspace thành công', data: ws });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Sửa workspace (OWNER hoặc ADMIN)
  fastify.patch('/api/workspaces/:id', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    const parsed = updateWorkspaceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: 'Dữ liệu không hợp lệ',
        errors: parsed.error.flatten().fieldErrors,
      });
    }
    if (member.role === 'MEMBER') {
      return reply.code(403).send({ message: 'Chỉ OWNER hoặc ADMIN mới được sửa Workspace.' });
    }
    try {
      const updated = await repo.updateWorkspace(member.workspaceId, parsed.data, userId, member.role);
      if (!updated) {
        return reply.code(404).send({ message: 'Không tìm thấy Workspace.' });
      }
      return reply.status(200).send({ message: 'Cập nhật Workspace thành công', data: updated });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Xóa workspace (chỉ OWNER)
  fastify.delete('/api/workspaces/:id', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    if (member.role !== 'OWNER') {
      return reply.code(403).send({ message: 'Chỉ OWNER mới được xóa Workspace.' });
    }
    try {
      const ok = await repo.deleteWorkspace(member.workspaceId, userId);
      if (!ok) {
        return reply.code(404).send({ message: 'Không tìm thấy Workspace.' });
      }
      return reply.status(200).send({ message: 'Xóa Workspace thành công' });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });
  // Thêm thành viên vào workspace (OWNER hoặc ADMIN)
  fastify.post('/api/workspaces/:id/members', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    if (member.role === 'MEMBER') {
      return reply.code(403).send({ message: 'Chỉ OWNER hoặc ADMIN mới được thêm thành viên.' });
    }
    const parsed = addMemberSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: 'Dữ liệu không hợp lệ',
        errors: parsed.error.flatten().fieldErrors,
      });
    }
    try {
      await repo.addMember(member.workspaceId, parsed.data.userId, parsed.data.role, userId);
      return reply.status(201).send({ message: 'Thêm thành viên thành công' });
    } catch (err: any) {
      if (err.message === 'Forbidden') {
        return reply.code(403).send({ message: 'Không có quyền thực hiện.' });
      }
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Đổi role thành viên (chỉ OWNER)
  fastify.patch('/api/workspaces/:id/members/:userId', async (request, reply) => {
    const invokerId = request.userId;
    if (!invokerId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    if (member.role !== 'OWNER') {
      return reply.code(403).send({ message: 'Chỉ OWNER mới được đổi quyền thành viên.' });
    }
    const parsed = updateRoleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        message: 'Dữ liệu không hợp lệ',
        errors: parsed.error.flatten().fieldErrors,
      });
    }
    const targetUserId = (request.params as { userId?: string }).userId as string;
    try {
      const ok = await repo.updateMemberRole(member.workspaceId, targetUserId, parsed.data.role, invokerId);
      if (!ok) {
        return reply.code(400).send({ message: 'Không thể thay đổi quyền này.' });
      }
      return reply.status(200).send({ message: 'Đổi quyền thành viên thành công' });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Xóa thành viên / tự rời khỏi workspace
  fastify.delete('/api/workspaces/:id/members/:userId', async (request, reply) => {
    const invokerId = request.userId;
    if (!invokerId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    const targetUserId = (request.params as { userId?: string }).userId as string;
    try {
      const ok = await repo.removeMember(member.workspaceId, targetUserId, invokerId);
      if (!ok) {
        return reply.code(400).send({ message: 'Không thể xóa thành viên này.' });
      }
      return reply.status(200).send({ message: 'Xóa thành viên thành công' });
    } catch {
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });

  // Liệt kê thành viên workspace
  fastify.get('/api/workspaces/:id/members', async (request, reply) => {
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    }
    const member = await requireMember(request, reply, repo);
    if (!member) return;
    try {
      const members = await repo.listMembers(member.workspaceId, userId);
      return reply.status(200).send({ message: 'Lấy danh sách thành viên thành công', data: members });
    } catch (err: any) {
      if (err.message === 'Forbidden') {
        return reply.code(403).send({ message: 'Không có quyền thực hiện.' });
      }
      return reply.status(500).send({ message: 'Lỗi máy chủ nội bộ' });
    }
  });
}
