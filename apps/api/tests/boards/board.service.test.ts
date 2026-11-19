import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Board } from '../../src/db/schema.js';
import { createBoardService } from '../../src/boards/board.service.js';
import { FakeBoardRepository, makeWorkspaceRepo } from './fakes.js';

const WORKSPACE_ID = randomUUID();
const USER_ID = randomUUID();
const OTHER_WORKSPACE_ID = randomUUID();

function setupService(role: string | null = 'MEMBER') {
  const boardRepo = new FakeBoardRepository();
  const workspaceRepo = makeWorkspaceRepo(role);
  const service = createBoardService(boardRepo, workspaceRepo);
  return { boardRepo, workspaceRepo, service };
}

describe('Board service - PBI-008: Tạo board', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('Tạo board "FlowBoard MVP" thành công, liên kết đúng workspaceId và người tạo có role Admin', async () => {
    const { boardRepo, service } = setupService();
    const { board } = await service.createBoard({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      name: 'FlowBoard MVP',
    });
    expect(board.name).toBe('FlowBoard MVP');
    expect(board.workspaceId).toBe(WORKSPACE_ID);
    expect(boardRepo.createCallCount).toBe(1);
    expect(boardRepo.members.get(board.id)?.has(USER_ID)).toBe(true);
  });

  it('Tạo board thất bại do trùng tên trong cùng Workspace: báo đúng lỗi và không tạo board mới', async () => {
    const { boardRepo, service } = setupService();
    await service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: 'FlowBoard MVP' });

    await expect(
      service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: 'FlowBoard MVP' }),
    ).rejects.toMatchObject({
      message: 'Tên bảng đã tồn tại trong Workspace này',
      statusCode: 409,
    });
    expect(boardRepo.createCallCount).toBe(1);
    expect(boardRepo.boards.size).toBe(1);
  });

  it('Cho phép trùng tên board khi thuộc Workspace khác', async () => {
    const { boardRepo, service } = setupService();
    await service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: 'FlowBoard MVP' });

    const { board } = await service.createBoard({
      workspaceId: OTHER_WORKSPACE_ID,
      userId: USER_ID,
      name: 'FlowBoard MVP',
    });
    expect(board.workspaceId).toBe(OTHER_WORKSPACE_ID);
    expect(boardRepo.createCallCount).toBe(2);
  });

  it('Tạo board thất bại khi tên chỉ chứa khoảng trắng', async () => {
    const { boardRepo, service } = setupService();
    await expect(
      service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: '   ' }),
    ).rejects.toMatchObject({
      message: 'Tên bảng không được để trống hoặc chỉ chứa khoảng trắng',
      statusCode: 400,
    });
    expect(boardRepo.createCallCount).toBe(0);
    expect(boardRepo.boards.size).toBe(0);
  });

  it('Tạo board thất bại khi tên vượt quá BOARD_NAME_MAX_LENGTH', async () => {
    const { boardRepo, service } = setupService();
    const longName = 'x'.repeat(101);
    await expect(
      service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: longName }),
    ).rejects.toMatchObject({
      message: 'Tên bảng quá dài, tối đa 100 ký tự',
      statusCode: 400,
    });
    expect(boardRepo.createCallCount).toBe(0);
  });

  it('Xử lý lỗi hệ thống khi tạo board: trả về 500, đúng thông báo và không tạo board mồ côi', async () => {
    const { boardRepo, service } = setupService();
    boardRepo.failCreate = true;

    await expect(
      service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: 'Board gặp lỗi' }),
    ).rejects.toMatchObject({
      message: 'Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.',
      statusCode: 500,
    });
    expect(boardRepo.createCallCount).toBe(1);
    expect(boardRepo.boards.size).toBe(0);
  });

  it('Tạo board thất bại 403 khi người dùng không thuộc Workspace', async () => {
    const { boardRepo, service } = setupService(null);
    await expect(
      service.createBoard({ workspaceId: WORKSPACE_ID, userId: USER_ID, name: 'FlowBoard MVP' }),
    ).rejects.toMatchObject({
      message: 'Bạn không phải thành viên của Workspace này.',
      statusCode: 403,
    });
    expect(boardRepo.createCallCount).toBe(0);
  });
});

describe('Board service - Lấy danh sách board', () => {
  it('Chỉ trả về board user có quyền trong Workspace, sắp xếp mới nhất trước, không lộ board của người khác', async () => {
    const { boardRepo, service } = setupService();
    const userB = randomUUID();

    const oldBoard: Board = {
      id: 'board-old',
      workspaceId: WORKSPACE_ID,
      name: 'Cũ',
      description: null,
      isArchived: false,
      createdAt: new Date('2026-10-26T00:00:00Z'),
      updatedAt: new Date('2026-10-26T00:00:00Z'),
    };
    const newBoard: Board = {
      id: 'board-new',
      workspaceId: WORKSPACE_ID,
      name: 'Mới',
      description: null,
      isArchived: false,
      createdAt: new Date('2026-10-27T00:00:00Z'),
      updatedAt: new Date('2026-10-27T00:00:00Z'),
    };
    const otherUserBoard: Board = {
      id: 'board-other',
      workspaceId: WORKSPACE_ID,
      name: 'Board người khác',
      description: null,
      isArchived: false,
      createdAt: new Date('2026-10-27T01:00:00Z'),
      updatedAt: new Date('2026-10-27T01:00:00Z'),
    };

    boardRepo.boards.set(oldBoard.id, oldBoard);
    boardRepo.boards.set(newBoard.id, newBoard);
    boardRepo.boards.set(otherUserBoard.id, otherUserBoard);
    boardRepo.members.set(oldBoard.id, new Set([USER_ID]));
    boardRepo.members.set(newBoard.id, new Set([USER_ID]));
    boardRepo.members.set(otherUserBoard.id, new Set([userB]));
    boardRepo.memberRoles.set(oldBoard.id, new Map([[USER_ID, 'Member']]));
    boardRepo.memberRoles.set(newBoard.id, new Map([[USER_ID, 'Admin']]));
    boardRepo.memberRoles.set(otherUserBoard.id, new Map([[userB, 'Admin']]));

    const boards = await service.listBoards({ workspaceId: WORKSPACE_ID, userId: USER_ID });
    expect(boards.map(b => b.id)).toEqual(['board-new', 'board-old']);
    expect(boards.map(b => b.name)).not.toContain('Board người khác');

    const boardsB = await service.listBoards({ workspaceId: WORKSPACE_ID, userId: userB });
    expect(boardsB.map(b => b.id)).toEqual(['board-other']);
  });

  it('Lấy danh sách board thất bại 403 khi user không thuộc Workspace', async () => {
    const { boardRepo, service } = setupService(null);
    await expect(
      service.listBoards({ workspaceId: WORKSPACE_ID, userId: USER_ID }),
    ).rejects.toMatchObject({
      message: 'Bạn không phải thành viên của Workspace này.',
      statusCode: 403,
    });
    expect(boardRepo.createCallCount).toBe(0);
  });
});