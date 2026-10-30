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
} as const;

export interface BoardService {
  createBoard(input: { workspaceId: string; userId: string; name: string; description?: string }): Promise<{ board: Board }>;
  listBoards(input: { workspaceId: string; userId: string }): Promise<BoardWithRole[]>;
}

export function createBoardService(
  boardRepo: BoardRepository,
  workspaceRepo: WorkspaceRepository,
): BoardService {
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

    async listBoards({ workspaceId, userId }) {
      const memberRole = await workspaceRepo.getMemberRole(workspaceId, userId);
      if (!memberRole) {
        throw new BoardError(403, BOARD_MESSAGE.FORBIDDEN);
      }
      return boardRepo.listBoardsByWorkspace(workspaceId, userId);
    },
  };
}