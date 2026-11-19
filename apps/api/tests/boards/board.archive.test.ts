import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createPasswords } from '../../src/password.js';
import { createBoardAuthorization } from '../../src/authorization/service.js';
import { createDbBoardReaders } from '../../src/authorization/repository.js';
import { config, fixtureUser, MemoryRepository, origin } from '../helpers.js';
import { FakeBoardRepository, makeWorkspaceRepo } from './fakes.js';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  vi.restoreAllMocks();
});

async function setupBoardArchiveFixture() {
  const settings = config();
  const passwords = await createPasswords(settings.argon2);
  const password = randomBytes(18).toString('hex');
  const hash = await passwords.hash(password);

  const admin = fixtureUser(hash);
  admin.email = 'admin@example.invalid';
  admin.fullName = 'Admin User';

  const member = fixtureUser(hash);
  member.email = 'member@example.invalid';
  member.fullName = 'Member User';

  const observer = fixtureUser(hash);
  observer.email = 'observer@example.invalid';
  observer.fullName = 'Observer User';

  const repo = new MemoryRepository();
  repo.users.set(admin.id, admin);
  repo.users.set(member.id, member);
  repo.users.set(observer.id, observer);

  const boardRepo = new FakeBoardRepository();
  boardRepo.actorNames.set(admin.id, admin.fullName);
  boardRepo.actorNames.set(member.id, member.fullName);
  boardRepo.actorNames.set(observer.id, observer.fullName);

  const workspaceRepo = makeWorkspaceRepo('MEMBER');

  app = await buildApp({ config: settings, repo, passwords, workspaceRepo, boardRepo });
  await app.ready();

  const workspaceId = randomUUID();
  const board = await boardRepo.createBoard({ workspaceId, name: 'Dự án FlowBoard' }, admin.id);
  boardRepo.members.get(board.id)!.add(member.id);
  boardRepo.members.get(board.id)!.add(observer.id);
  boardRepo.memberRoles.get(board.id)!.set(member.id, 'Member');
  boardRepo.memberRoles.get(board.id)!.set(observer.id, 'Observer');

  async function loginAs(email: string) {
    const res = await app!.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email, password },
    });
    return { authorization: `Bearer ${res.json().data.accessToken}` };
  }

  return {
    app: app!,
    admin,
    member,
    observer,
    workspaceId,
    board,
    boardRepo,
    loginAs,
  };
}

describe('[PBI-040] Lưu trữ, Khôi phục và Xóa vĩnh viễn Board (BDD)', () => {
  it('Scenario 1 & 3: Admin lưu trữ Board, ẩn khỏi danh sách chính, hiện ở danh sách đã lưu trữ, rồi khôi phục lại', async () => {
    const f = await setupBoardArchiveFixture();
    const adminHeaders = await f.loginAs(f.admin.email);

    // Scenario 1: Archive Board
    const archiveRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/boards/${f.board.id}/archive`,
      headers: adminHeaders,
    });
    expect(archiveRes.statusCode).toBe(200);
    expect(archiveRes.json().data.isArchived).toBe(true);
    expect(archiveRes.json().data.activity).toBe("Admin User đã lưu trữ Board 'Dự án FlowBoard'");

    // Board không còn hiển thị trong danh sách chính
    const activeListRes = await f.app.inject({
      method: 'GET',
      url: `/api/workspaces/${f.workspaceId}/boards`,
      headers: adminHeaders,
    });
    expect(activeListRes.statusCode).toBe(200);
    expect(activeListRes.json().data).toHaveLength(0);

    // Board xuất hiện trong danh sách đã lưu trữ (?archived=true)
    const archivedListRes = await f.app.inject({
      method: 'GET',
      url: `/api/workspaces/${f.workspaceId}/boards?archived=true`,
      headers: adminHeaders,
    });
    expect(archivedListRes.statusCode).toBe(200);
    expect(archivedListRes.json().data).toHaveLength(1);
    expect(archivedListRes.json().data[0].id).toBe(f.board.id);

    // Scenario 3: Restore Board
    const restoreRes = await f.app.inject({
      method: 'PATCH',
      url: `/api/boards/${f.board.id}/restore`,
      headers: adminHeaders,
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().data.isArchived).toBe(false);
    expect(restoreRes.json().data.activity).toBe("Admin User đã khôi phục Board 'Dự án FlowBoard'");

    const restoredListRes = await f.app.inject({
      method: 'GET',
      url: `/api/workspaces/${f.workspaceId}/boards`,
      headers: adminHeaders,
    });
    expect(restoredListRes.statusCode).toBe(200);
    expect(restoredListRes.json().data).toHaveLength(1);
  });

  it('Scenario 2: Board đã lưu trữ không thể truy cập hoặc chỉnh sửa', async () => {
    const f = await setupBoardArchiveFixture();
    const adminHeaders = await f.loginAs(f.admin.email);
    await f.boardRepo.setBoardArchived(f.board.id, true);

    const getRes = await f.app.inject({
      method: 'GET',
      url: `/api/boards/${f.board.id}`,
      headers: adminHeaders,
    });
    expect(getRes.statusCode).toBe(403);
    expect(getRes.json().error.message).toBe('Board này đã được lưu trữ');

    // Guard tầng Authorization cũng chặn thao tác tạo thẻ/đổi tên list khi board.is_archived = true
    const dbReaders = createDbBoardReaders({
      async query(sql) {
        const s = String(sql);
        if (s.includes('board_members')) {
          return { rows: [{ user_id: f.admin.id, board_id: f.board.id, role: 'Admin' }] };
        }
        if (s.includes('FROM lists')) {
          return { rows: [{ id: 'list-1', board_id: f.board.id }] };
        }
        if (s.includes('FROM boards')) {
          return { rows: [{ is_archived: true }] };
        }
        return { rows: [] };
      },
    });
    const authGuard = createBoardAuthorization(dbReaders);
    await expect(
      authGuard.assertAllowed({
        actor: { userId: f.admin.id },
        action: 'card.create',
        target: { kind: 'list', listId: 'list-1' },
      }),
    ).rejects.toMatchObject({ statusCode: 403, message: 'Board này đã được lưu trữ' });
  });

  it('Scenario 4 & 7: Admin xóa vĩnh viễn Board (cả Board có dữ liệu lẫn Board rỗng)', async () => {
    const f = await setupBoardArchiveFixture();
    const adminHeaders = await f.loginAs(f.admin.email);

    const emptyBoard = await f.boardRepo.createBoard({ workspaceId: f.workspaceId, name: 'Board Rỗng' }, f.admin.id);

    // Xóa Board chính
    const delMainRes = await f.app.inject({
      method: 'DELETE',
      url: `/api/boards/${f.board.id}`,
      headers: adminHeaders,
    });
    expect(delMainRes.statusCode).toBe(200);
    expect(delMainRes.json().data.deleted).toBe(true);
    expect(delMainRes.json().data.activity).toBe("Admin User đã xóa vĩnh viễn Board 'Dự án FlowBoard'");
    expect(await f.boardRepo.findBoardById(f.board.id)).toBeNull();

    // Xóa Board rỗng
    const delEmptyRes = await f.app.inject({
      method: 'DELETE',
      url: `/api/boards/${emptyBoard.id}`,
      headers: adminHeaders,
    });
    expect(delEmptyRes.statusCode).toBe(200);
    expect(delEmptyRes.json().data.deleted).toBe(true);
    expect(delEmptyRes.json().data.activity).toBe("Admin User đã xóa vĩnh viễn Board 'Board Rỗng'");
  });

  it('Scenario 5 & 6: Member và Observer đều bị chặn 403 khi cố lưu trữ, khôi phục hoặc xóa Board', async () => {
    const f = await setupBoardArchiveFixture();
    const memberHeaders = await f.loginAs(f.member.email);
    const observerHeaders = await f.loginAs(f.observer.email);

    for (const headers of [memberHeaders, observerHeaders]) {
      const r1 = await f.app.inject({ method: 'PATCH', url: `/api/boards/${f.board.id}/archive`, headers });
      const r2 = await f.app.inject({ method: 'PATCH', url: `/api/boards/${f.board.id}/restore`, headers });
      const r3 = await f.app.inject({ method: 'DELETE', url: `/api/boards/${f.board.id}`, headers });
      expect(r1.statusCode).toBe(403);
      expect(r2.statusCode).toBe(403);
      expect(r3.statusCode).toBe(403);
    }
    expect((await f.boardRepo.findBoardById(f.board.id))?.isArchived).toBe(false);
  });

  it('Scenario 8: Lỗi hệ thống 500 khi lưu trữ/khôi phục/xóa Board trả về thông báo chuẩn BDD và không đổi trạng thái', async () => {
    const f = await setupBoardArchiveFixture();
    const adminHeaders = await f.loginAs(f.admin.email);
    f.boardRepo.failArchive = true;
    f.boardRepo.failDelete = true;

    const errArchive = await f.app.inject({
      method: 'PATCH',
      url: `/api/boards/${f.board.id}/archive`,
      headers: adminHeaders,
    });
    expect(errArchive.statusCode).toBe(500);
    expect(errArchive.json().error.message).toBe(
      'Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau.',
    );
    expect((await f.boardRepo.findBoardById(f.board.id))?.isArchived).toBe(false);

    const errDelete = await f.app.inject({
      method: 'DELETE',
      url: `/api/boards/${f.board.id}`,
      headers: adminHeaders,
    });
    expect(errDelete.statusCode).toBe(500);
    expect(await f.boardRepo.findBoardById(f.board.id)).not.toBeNull();
  });
});
