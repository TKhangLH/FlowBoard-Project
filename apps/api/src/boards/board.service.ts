import { BOARD_NAME_MAX_LENGTH } from './board.constants.js';
import type { BoardRepository, BoardWithRole } from './board.repository.js';
import type { WorkspaceRepository } from '../repository.js';
import type { Board } from '../db/schema.js';

export class BoardError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

export const BOARD_MESSAGE = {
  EMPTY: 'Tên bảng không được để trống hoặc chỉ chứa khoảng trắng',
  tooLong: (maxLength: number) => `Tên bảng quá dài, tối đa ${maxLength} ký tự`,
  DUPLICATE: 'Tên bảng đã tồn tại trong Workspace này',
  SYSTEM: 'Đã xảy ra lỗi trong quá trình tạo bảng. Vui lòng thử lại sau.',
  FORBIDDEN: 'Bạn không phải thành viên của Workspace này.',
  BOARD_NOT_FOUND: 'Không tìm thấy bảng.',
  ADMIN_ONLY: 'Chỉ Admin của Board mới có quyền thực hiện thao tác này.',
  ARCHIVED_ACCESS: 'Board này đã được lưu trữ',
  ARCHIVE_SYSTEM: 'Đã xảy ra lỗi trong quá trình lưu trữ Board. Vui lòng thử lại sau.',
} as const;

export interface BoardService {
  createBoard(input: { workspaceId: string; userId: string; name: string; description?: string }): Promise<{ board: Board }>;
  listBoards(input: { workspaceId: string; userId: string; archived?: boolean }): Promise<BoardWithRole[]>;
  getBoard(input: { boardId: string; userId: string }): Promise<BoardWithRole>;
  archiveBoard(input: { boardId: string; userId: string }): Promise<{ board: Board; activity: string }>;
  restoreBoard(input: { boardId: string; userId: string }): Promise<{ board: Board; activity: string }>;
  deleteBoard(input: { boardId: string; userId: string }): Promise<{ boardId: string; activity: string }>;
}

export function createBoardService(
  boardRepo: BoardRepository,
  workspaceRepo: WorkspaceRepository,
): BoardService {
  async function requireBoardAdmin(boardId: string, userId: string): Promise<{ board: Board; actorName: string }> {
    if (!boardRepo.findBoardById || !boardRepo.findUserBoardRole) {
      throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
    }

    const board = await boardRepo.findBoardById(boardId);
    if (!board) {
      throw new BoardError(404, BOARD_MESSAGE.BOARD_NOT_FOUND);
    }

    const role = await boardRepo.findUserBoardRole(boardId, userId);
    if (role !== 'Admin') {
      throw new BoardError(403, BOARD_MESSAGE.ADMIN_ONLY);
    }

    const actorName = (await boardRepo.findActorName?.(userId)) ?? 'Admin';
    return { board, actorName };
  }

  return {
    async createBoard({ workspaceId, userId, name, description }) {
      const trimmedName = name.trim();

      if (trimmedName.length === 0) {
        throw new BoardError(400, BOARD_MESSAGE.EMPTY);
      }

      if (trimmedName.length > BOARD_NAME_MAX_LENGTH) {
        throw new BoardError(400, BOARD_MESSAGE.tooLong(BOARD_NAME_MAX_LENGTH));
      }

      const memberRole = await workspaceRepo.getMemberRole(workspaceId, userId);
      if (!memberRole) {
        throw new BoardError(403, BOARD_MESSAGE.FORBIDDEN);
      }

      const existing = await boardRepo.findBoardByNameInWorkspace(workspaceId, trimmedName);
      if (existing) {
        throw new BoardError(409, BOARD_MESSAGE.DUPLICATE);
      }

      let board: Board;
      try {
        board = await boardRepo.createBoard({ workspaceId, name: trimmedName, description }, userId);
      } catch {
        throw new BoardError(500, BOARD_MESSAGE.SYSTEM);
      }

      return { board };
    },

    async listBoards({ workspaceId, userId, archived = false }) {
      const memberRole = await workspaceRepo.getMemberRole(workspaceId, userId);
      if (!memberRole) {
        throw new BoardError(403, BOARD_MESSAGE.FORBIDDEN);
      }
      return boardRepo.listBoardsByWorkspace(workspaceId, userId, { archived });
    },

    async getBoard({ boardId, userId }) {
      if (!boardRepo.findBoardById || !boardRepo.findUserBoardRole) {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      const board = await boardRepo.findBoardById(boardId);
      if (!board) {
        throw new BoardError(404, BOARD_MESSAGE.BOARD_NOT_FOUND);
      }
      const role = await boardRepo.findUserBoardRole(boardId, userId);
      if (!role) {
        throw new BoardError(403, BOARD_MESSAGE.FORBIDDEN);
      }
      if (board.isArchived) {
        throw new BoardError(403, BOARD_MESSAGE.ARCHIVED_ACCESS);
      }
      return { ...board, role };
    },

    async archiveBoard({ boardId, userId }) {
      const { actorName } = await requireBoardAdmin(boardId, userId);
      if (!boardRepo.setBoardArchived) {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      let updated: Board | null;
      try {
        updated = await boardRepo.setBoardArchived(boardId, true);
      } catch {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      if (!updated) {
        throw new BoardError(404, BOARD_MESSAGE.BOARD_NOT_FOUND);
      }
      const activity = `${actorName} đã lưu trữ Board '${updated.name}'`;
      return { board: updated, activity };
    },

    async restoreBoard({ boardId, userId }) {
      const { actorName } = await requireBoardAdmin(boardId, userId);
      if (!boardRepo.setBoardArchived) {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      let updated: Board | null;
      try {
        updated = await boardRepo.setBoardArchived(boardId, false);
      } catch {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      if (!updated) {
        throw new BoardError(404, BOARD_MESSAGE.BOARD_NOT_FOUND);
      }
      const activity = `${actorName} đã khôi phục Board '${updated.name}'`;
      return { board: updated, activity };
    },

    async deleteBoard({ boardId, userId }) {
      const { board, actorName } = await requireBoardAdmin(boardId, userId);
      if (!boardRepo.deleteBoard) {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      let deleted: boolean;
      try {
        deleted = await boardRepo.deleteBoard(boardId);
      } catch {
        throw new BoardError(500, BOARD_MESSAGE.ARCHIVE_SYSTEM);
      }
      if (!deleted) {
        throw new BoardError(404, BOARD_MESSAGE.BOARD_NOT_FOUND);
      }
      const activity = `${actorName} đã xóa vĩnh viễn Board '${board.name}'`;
      return { boardId, activity };
    },
  };
}
