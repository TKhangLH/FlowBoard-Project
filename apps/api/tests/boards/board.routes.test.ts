import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createPasswords } from '../../src/password.js';
import { config, fixtureUser, MemoryRepository, origin } from '../helpers.js';
import { FakeBoardRepository, makeWorkspaceRepo } from './fakes.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  vi.restoreAllMocks();
});

async function setupApp(workspaceRole: string | null = 'MEMBER') {
  const settings = config();
  const passwords = await createPasswords(settings.argon2);
  const password = randomBytes(18).toString('hex');
  const user = fixtureUser(await passwords.hash(password));
  const repo = new MemoryRepository();
  repo.users.set(user.id, user);

  const boardRepo = new FakeBoardRepository();
  const workspaceRepo = makeWorkspaceRepo(workspaceRole);

  app = await buildApp({ config: settings, repo, passwords, workspaceRepo, boardRepo });
  await app.ready();

  const login = (email = user.email, pw = password) =>
    app!.inject({ method: 'POST', url: '/api/auth/login', headers: origin, payload: { email, password: pw } });

  return { app: app!, user, password, boardRepo, workspaceRepo, login };
}

describe('Board routes - PBI-008', () => {
  it('POST tạo board yêu cầu xác thực (401 khi chưa đăng nhập)', async () => {
    const { app } = await setupApp();
    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${randomUUID()}/boards`,
      headers: origin,
      payload: { name: 'FlowBoard MVP' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET danh sách board yêu cầu xác thực (401 khi chưa đăng nhập)', async () => {
    const { app } = await setupApp();
    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${randomUUID()}/boards`,
      headers: origin,
    });
    expect(res.statusCode).toBe(401);
  });

  it('Tạo board thành công qua API: 201, liên kết workspace, người tạo là Admin', async () => {
    const { app, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: 'FlowBoard MVP' },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json().data).toMatchObject({ name: 'FlowBoard MVP', workspaceId, role: 'Admin' });
    expect(boardRepo.createCallCount).toBe(1);
  });

  it('Tạo board thất bại 403 khi người dùng không thuộc Workspace', async () => {
    const { app, user, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue(null);
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: 'X' },
    });

    expect(res.statusCode).toBe(403);
    expect(workspaceRepo.getMemberRole).toHaveBeenCalledWith(workspaceId, user.id);
    expect(boardRepo.createCallCount).toBe(0);
  });

  it('Tạo board thất bại 409 do trùng tên trong cùng Workspace', async () => {
    const { app, user, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');
    boardRepo.boards.set('existing', {
      id: 'existing',
      workspaceId,
      name: 'FlowBoard MVP',
      description: null,
      isArchived: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    boardRepo.members.set('existing', new Set([user.id]));
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: 'FlowBoard MVP' },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toBe('Tên bảng đã tồn tại trong Workspace này');
    expect(boardRepo.createCallCount).toBe(0);
  });

  it('Tạo board thất bại 400 khi tên chỉ chứa khoảng trắng', async () => {
    const { app, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: '   ' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Tên bảng không được để trống hoặc chỉ chứa khoảng trắng');
    expect(boardRepo.createCallCount).toBe(0);
  });

  it('Tạo board thất bại 400 khi tên quá dài', async () => {
    const { app, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: 'x'.repeat(101) },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Tên bảng quá dài, tối đa 100 ký tự');
    expect(boardRepo.createCallCount).toBe(0);
  });

  it('Xử lý lỗi hệ thống khi tạo board: trả về 500, đúng thông báo và không tạo board', async () => {
    const { app, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');
    boardRepo.failCreate = true;
    const token = (await login()).json().data.accessToken;

    const res = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
      payload: { name: 'Board gặp lỗi' },
    });

    expect(res.statusCode).toBe(500);
    expect(res.json().error.message).toBe('Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.');
    expect(boardRepo.boards.size).toBe(0);
  });

  it('GET danh sách board: chỉ board user có quyền, sắp xếp mới nhất trước, không lộ board của người khác', async () => {
    const { app, user, boardRepo, workspaceRepo, login } = await setupApp();
    const workspaceId = randomUUID();
    vi.mocked(workspaceRepo.getMemberRole).mockResolvedValue('MEMBER');

    const older = {
      id: 'b-old', workspaceId, name: 'Cũ', description: null, isArchived: false,
      createdAt: new Date('2026-10-26T00:00:00Z'), updatedAt: new Date('2026-10-26T00:00:00Z'),
    };
    const newer = {
      id: 'b-new', workspaceId, name: 'Mới', description: null, isArchived: false,
      createdAt: new Date('2026-10-27T00:00:00Z'), updatedAt: new Date('2026-10-27T00:00:00Z'),
    };
    boardRepo.boards.set(older.id, older);
    boardRepo.boards.set(newer.id, newer);
    boardRepo.members.set(older.id, new Set([user.id]));
    boardRepo.memberRoles.set(older.id, new Map([[user.id, 'Member']]));
    boardRepo.members.set(newer.id, new Set([user.id]));
    boardRepo.memberRoles.set(newer.id, new Map([[user.id, 'Observer']]));

    const otherUserId = randomUUID();
    boardRepo.boards.set('b-other', { ...older, id: 'b-other', name: 'Không thuộc về user' });
    boardRepo.members.set('b-other', new Set([otherUserId]));

    const token = (await login()).json().data.accessToken;
    const res = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/boards`,
      headers: { ...origin, authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().data.map((b: { id: string }) => b.id)).toEqual(['b-new', 'b-old']);
    expect(res.json().data.map((b: { role: string }) => b.role)).toEqual(['Observer', 'Member']);
    expect(res.json().data.map((b: { name: string }) => b.name)).not.toContain('Không thuộc về user');
  });
});