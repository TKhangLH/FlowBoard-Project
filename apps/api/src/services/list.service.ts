import { z } from 'zod';
import type { BoardAuthorization, ListAction, ListRecord, ListRepository, ListTransaction } from '../repositories/list.repository.js';
import { createListInputSchema, updateListInputSchema, deleteListInputSchema, listNameSchema, LISTS_PER_BOARD_LIMIT } from './list.schema.js';

export type ListErrorCode = 'VALIDATION_ERROR' | 'UNAUTHENTICATED' | 'BOARD_NOT_FOUND'
  | 'LIST_NOT_FOUND' | 'LIST_TITLE_EXISTS' | 'LIST_LIMIT_REACHED' | 'LIST_NOT_EMPTY'
  | 'LIST_CARD_DELETION_NOT_IMPLEMENTED' | 'LIST_POSITION_EXHAUSTED';

export class ListError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ListErrorCode,
    message: string,
    public readonly details?: { cardCount: number },
  ) { super(message); }
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
  return result.data;
}

export function createListService(repo: ListRepository, authorization: BoardAuthorization) {
  function actor(value: unknown): string {
    const result = z.string().uuid().safeParse(value);
    if (!result.success) throw new ListError(401, 'UNAUTHENTICATED', 'Yêu cầu đăng nhập.');
    return result.data;
  }

  async function withinBoard<T>(actorId: string, boardId: string, action: ListAction,
    work: (tx: ListTransaction) => Promise<T>): Promise<T> {
    return repo.transaction(async tx => {
      await authorization.assertPermission(tx, { actorId, boardId, action });
      if (!await tx.lockBoard(boardId)) throw new ListError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
      return work(tx);
    });
  }

  async function requireList(tx: ListTransaction, boardId: string, listId: string) {
    const list = await tx.findList(boardId, listId);
    if (!list || list.boardId !== boardId || list.id !== listId) {
      throw new ListError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách trong bảng.');
    }
    return list;
  }

  async function uniqueTitle(tx: ListTransaction, boardId: string, title: string, excludeListId?: string) {
    if (await tx.titleExists(boardId, title, excludeListId)) {
      throw new ListError(409, 'LIST_TITLE_EXISTS', 'Tên danh sách đã tồn tại trong bảng này.');
    }
  }

  return {
    async create(actorId: unknown, input: unknown) {
      const userId = actor(actorId);
      const data = parse(createListInputSchema, input);
      return withinBoard(userId, data.boardId, 'list.create', async tx => {
        await uniqueTitle(tx, data.boardId, data.title);
        const stats = await tx.getBoardListStats(data.boardId);
        if (stats.count >= LISTS_PER_BOARD_LIMIT) {
          throw new ListError(409, 'LIST_LIMIT_REACHED', 'Bảng đã đạt số lượng danh sách tối đa.');
        }
        const position = (stats.maxPosition ?? -1) + 1;
        if (!Number.isInteger(position) || position < 0 || position > 2147483647) {
          throw new ListError(409, 'LIST_POSITION_EXHAUSTED', 'Không thể cấp thứ tự danh sách mới.');
        }
        return tx.createList({ ...data, position });
      });
    },
    async update(actorId: unknown, input: unknown) {
      const userId = actor(actorId);
      const data = parse(updateListInputSchema, input);
      return withinBoard(userId, data.boardId, 'list.update', async tx => {
        await requireList(tx, data.boardId, data.listId);
        await uniqueTitle(tx, data.boardId, data.title, data.listId);
        return tx.updateTitle(data.boardId, data.listId, data.title);
      });
    },
    async updateTitleById(actorId: unknown, listId: unknown, title: unknown) {
      const userId = actor(actorId);
      const validListId = z.string().uuid().safeParse(listId);
      if (!validListId.success) {
        throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
      }
      const validTitle = listNameSchema.safeParse(title);
      if (!validTitle.success) {
        const issue = validTitle.error.issues.find(i => i.code === 'custom');
        throw new ListError(400, 'VALIDATION_ERROR', issue?.message ?? 'Dữ liệu danh sách không hợp lệ.');
      }
      return repo.transaction(async tx => {
        let list: ListRecord | null = null;
        if (tx.findListById) {
          list = await tx.findListById(validListId.data);
        }
        if (!list) {
          throw new ListError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        await authorization.assertPermission(tx, { actorId: userId, boardId: list.boardId, action: 'list.update' });
        if (!await tx.lockBoard(list.boardId)) {
          throw new ListError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        await uniqueTitle(tx, list.boardId, validTitle.data, list.id);
        return tx.updateTitle(list.boardId, list.id, validTitle.data);
      });
    },
    async delete(actorId: unknown, input: unknown) {
      const userId = actor(actorId);
      const data = parse(deleteListInputSchema, input);
      return withinBoard(userId, data.boardId, 'list.delete', async tx => {
        await requireList(tx, data.boardId, data.listId);
        const cardCount = await tx.countCards(data.boardId, data.listId);
        if (cardCount > 0) {
          if (!data.confirmDeleteCards) {
            throw new ListError(409, 'LIST_NOT_EMPTY', 'Danh sách này đang chứa thẻ. Bạn có chắc chắn muốn xóa toàn bộ không?', { cardCount });
          }
          throw new ListError(501, 'LIST_CARD_DELETION_NOT_IMPLEMENTED', 'Xóa danh sách có thẻ chưa được hỗ trợ.');
        }
        if (await tx.deleteEmptyList(data.boardId, data.listId) === 'not-empty') {
          throw new ListError(409, 'LIST_NOT_EMPTY', 'Danh sách đã có thẻ. Vui lòng kiểm tra lại.');
        }
      });
    },
    async setArchived(actorId: unknown, listId: unknown, isArchived: boolean, expectedBoardId?: unknown) {
      const userId = actor(actorId);
      const validListId = z.string().uuid().safeParse(listId);
      if (!validListId.success) {
        throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
      }
      let boardIdFilter: string | undefined;
      if (expectedBoardId !== undefined) {
        const validBoardId = z.string().uuid().safeParse(expectedBoardId);
        if (!validBoardId.success) {
          throw new ListError(400, 'VALIDATION_ERROR', 'Dữ liệu danh sách không hợp lệ.');
        }
        boardIdFilter = validBoardId.data;
      }

      return repo.transaction(async tx => {
        let list: ListRecord | null = null;
        if (boardIdFilter) {
          list = await tx.findList(boardIdFilter, validListId.data);
        } else if (tx.findListById) {
          list = await tx.findListById(validListId.data);
        }
        if (!list) {
          throw new ListError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        await authorization.assertPermission(tx, { actorId: userId, boardId: list.boardId, action: 'list.update' });
        if (!await tx.lockBoard(list.boardId)) {
          throw new ListError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        if (!tx.updateArchived) {
          throw new Error('updateArchived is not implemented');
        }
        return tx.updateArchived(list.boardId, list.id, isArchived);
      });
    },
  };
}
