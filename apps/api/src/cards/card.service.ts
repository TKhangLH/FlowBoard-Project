import { z } from 'zod';
import type { DueDatePublisher } from '../realtime/card-events.js';
import type { AuthenticatedActor } from '../authorization/contracts.js';
import { BoardAuthorizationError, createBoardAuthorization } from '../authorization/service.js';
import type { CardCreateRepository, CardCreateTransaction, CardKeyAllocator, CardRecord } from './card.contracts.js';
import { CardMoveError, type CardMoveRepository } from './card.contracts.js';
import {
  CARD_MAX_LIMIT,
  cardCopyInputSchema,
  cardCreateInputSchema,
  cardDueDateBodySchema,
  cardIdParamSchema,
  cardMoveInputSchema,
  cardUpdateDescriptionInputSchema,
  cardUpdateInputSchema,
} from './card.schema.js';

export type CardErrorCode = 'VALIDATION_ERROR' | 'LIST_NOT_FOUND' | 'BOARD_NOT_FOUND'
  | 'CARD_NOT_FOUND' | 'CARD_NOT_ARCHIVED' | 'CARD_LIMIT_REACHED' | 'CARD_ORDER_UNAVAILABLE' | 'INTERNAL_ERROR';
export type CardCreateErrorCode = CardErrorCode;

export class CardCreateError extends Error {
  constructor(public readonly statusCode: 400 | 404 | 409 | 500 | 503,
    public readonly code: CardErrorCode, message: string) {
    super(message);
    this.name = 'CardCreateError';
  }
}
export const CardError = CardCreateError;

export interface CardTransaction<Key> extends CardCreateTransaction<Key> {
  updateTitle?(cardId: string, title: string): Promise<CardRecord<Key>>;
  updateDescription?(cardId: string, description: string): Promise<CardRecord<Key>>;
  moveCard?(input: { cardId: string; listId: string; position: Key }): Promise<CardRecord<Key>>;
  updateDueDate?(cardId: string, dueDate: Date | null): Promise<CardRecord<Key> & { listTitle?: string }>;
  updateArchived?(cardId: string, isArchived: boolean): Promise<CardRecord<Key>>;
  deleteArchivedCard?(cardId: string, boardId: string): Promise<boolean>;
}

export type CardRepository<Key> = {
  transaction<T>(work: (tx: CardTransaction<Key>) => Promise<T>): Promise<T>;
};

const actorSchema = z.object({ userId: z.string().uuid().transform(value => value.toLowerCase()) }).strict();
const boardIdSchema = z.string().uuid();
const orderUnavailable = () => new CardCreateError(503, 'CARD_ORDER_UNAVAILABLE', 'Không thể cấp thứ tự thẻ.');
const moveOrderUnavailable = () => new CardMoveError(500, 'ORDER_UNAVAILABLE', 'Không thể cấp thứ tự thẻ.');

export function isCardOverdue(
  dueDate: Date | string | null | undefined,
  listTitle: string | null | undefined,
  now = new Date(),
): boolean {
  if (!dueDate) return false;
  const d = typeof dueDate === 'string' ? new Date(dueDate) : dueDate;
  if (isNaN(d.getTime())) return false;
  const title = (listTitle ?? '').trim().toLowerCase();
  const isDone = title === 'done' || title === 'hoàn thành';
  return d.getTime() < now.getTime() && !isDone;
}

export function createCardService<Key>(
  repository: CardCreateRepository<Key> | CardRepository<Key> | CardMoveRepository<Key>,
  allocator: CardKeyAllocator<Key>,
  events?: DueDatePublisher,
) {
  async function requireList(tx: CardCreateTransaction<Key>, listId: string) {
    const list = await tx.resources.findList(listId);
    if (!list) throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
    if (list.id !== listId || !boardIdSchema.safeParse(list.boardId).success) {
      throw new BoardAuthorizationError(503);
    }
    return list;
  }

  return {
    async copy(actor: AuthenticatedActor | null | undefined, input: unknown) {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);
      const parsed = cardCopyInputSchema.safeParse(input);
      if (!parsed.success) throw new CardCreateError(400, 'VALIDATION_ERROR', 'Tên hoặc vị trí sao chép không hợp lệ.');
      const data = parsed.data;
      return (repository as CardRepository<Key>).transaction(async tx => {
        const authorization = createBoardAuthorization(tx);
        const source = await authorization.assertAllowed({ actor: identity.data, action: 'card.read', target: { kind: 'card', cardId: data.id } });
        const destination = { kind: 'list' as const, listId: data.listId, expectedBoardId: data.boardId };
        await authorization.assertAllowed({ actor: identity.data, action: 'card.create', target: destination });
        for (const boardId of [...new Set([source.boardId, data.boardId])].sort()) {
          if (!await tx.lockBoard(boardId)) throw new BoardAuthorizationError(403);
        }
        await authorization.assertAllowed({ actor: identity.data, action: 'card.read',
          target: { kind: 'card', cardId: data.id, expectedBoardId: source.boardId } });
        await authorization.assertAllowed({ actor: identity.data, action: 'card.create', target: destination });
        if (!tx.getCopyPositions || !tx.insertCardCopy || !allocator.allocateBetween) throw orderUnavailable();
        const cards = await tx.getCopyPositions(data.boardId, data.listId);
        if (!cards) throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách đang hoạt động.');
        if (cards.length >= CARD_MAX_LIMIT) throw new CardCreateError(409, 'CARD_LIMIT_REACHED', 'Danh sách đã đạt số lượng thẻ tối đa');

        const visible = cards.filter(card => !card.isArchived);
        const nextCard = visible[data.index];
        const insertion = nextCard ? cards.indexOf(nextCard) : cards.length;
        const previous = cards[insertion - 1]?.position ?? null;
        const next = cards[insertion]?.position ?? null;
        if ((previous !== null && !allocator.isValid(previous)) || (next !== null && !allocator.isValid(next))) throw orderUnavailable();
        const position = await allocator.allocateBetween(previous, next);
        if (!allocator.isValid(position) || (previous !== null && allocator.compare(previous, position) >= 0)
          || (next !== null && allocator.compare(position, next) >= 0)) throw orderUnavailable();
        const copied = await tx.insertCardCopy({ ...data, sourceId: data.id, sourceBoardId: source.boardId, position });
        if (!copied) throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ nguồn đang hoạt động.');
        return copied;
      });
    },

    /** actor comes exclusively from trusted backend authentication, never JSON. */
    async create(actor: AuthenticatedActor | null | undefined, input: unknown) {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);
      const parsed = cardCreateInputSchema.safeParse(input);
      if (!parsed.success) {
        const titleIssue = parsed.error.issues.find(issue => issue.path[0] === 'title' && issue.code === 'custom');
        throw new CardCreateError(400, 'VALIDATION_ERROR', titleIssue?.message ?? 'Dữ liệu thẻ không hợp lệ.');
      }
      const data = parsed.data;
      return (repository as CardRepository<Key>).transaction(async tx => {
        const initial = await requireList(tx, data.listId);
        // Only authoritative ownership chooses the lock; URL boardId is a constraint.
        if (!await tx.lockBoard(initial.boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        const current = await requireList(tx, data.listId);
        // Never follow ownership changes while holding a different Board's lock.
        if (current.boardId !== initial.boardId) throw new BoardAuthorizationError(403);
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data, action: 'card.create',
          target: { kind: 'list', listId: data.listId, expectedBoardId: data.boardId },
        }, async context => {
          if (context.boardId !== initial.boardId) throw new BoardAuthorizationError(403);
          const stats = await tx.getCardStats(context.boardId, data.listId);
          if (!Number.isSafeInteger(stats.count) || stats.count < 0
            || (stats.count === 0) !== (stats.lastKey === null)) throw orderUnavailable();
          if (stats.count >= CARD_MAX_LIMIT) {
            throw new CardCreateError(409, 'CARD_LIMIT_REACHED', 'Danh sách đã đạt số lượng thẻ tối đa');
          }
          if (stats.lastKey !== null && !allocator.isValid(stats.lastKey)) throw orderUnavailable();
          const position = await allocator.allocateAfter(stats.lastKey);
          if (position === null || position === undefined || !allocator.isValid(position)) throw orderUnavailable();
          if (stats.lastKey !== null) {
            const comparison = allocator.compare(position, stats.lastKey);
            if (!Number.isFinite(comparison) || comparison <= 0) throw orderUnavailable();
          }
          return tx.insertCard({ boardId: context.boardId, listId: data.listId, title: data.title, position,
            ...(data.dueDate ? { dueDate: new Date(data.dueDate) } : {}) });
        });
      });
    },

    async updateTitle(actor: AuthenticatedActor | null | undefined, input: unknown): Promise<CardRecord<Key>> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);
      const parsed = cardUpdateInputSchema.safeParse(input);
      if (!parsed.success) {
        const titleIssue = parsed.error.issues.find(issue => issue.path[0] === 'title' && issue.code === 'custom');
        throw new CardCreateError(400, 'VALIDATION_ERROR', titleIssue?.message ?? 'Dữ liệu thẻ không hợp lệ.');
      }
      const data = parsed.data;
      return (repository as CardRepository<Key>).transaction(async tx => {
        const cardResource = await tx.resources.findCard(data.id);
        if (!cardResource) {
          throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const listResource = await tx.resources.findList(cardResource.listId);
        if (!listResource || !boardIdSchema.safeParse(listResource.boardId).success) {
          throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        const boardId = listResource.boardId;
        if (!await tx.lockBoard(boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.update',
          target: { kind: 'card', cardId: data.id, expectedBoardId: boardId },
        }, async () => {
          if (tx.updateTitle) {
            return tx.updateTitle(data.id, data.title);
          }
          throw new CardCreateError(500, 'INTERNAL_ERROR', 'Không thể cập nhật tiêu đề thẻ.');
        });
      });
    },

    async updateDescription(actor: AuthenticatedActor | null | undefined, input: unknown): Promise<CardRecord<Key>> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);
      const parsed = cardUpdateDescriptionInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mô tả thẻ không hợp lệ.');
      }
      const data = parsed.data;
      return (repository as CardRepository<Key>).transaction(async tx => {
        const cardResource = await tx.resources.findCard(data.id);
        if (!cardResource) {
          throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const listResource = await tx.resources.findList(cardResource.listId);
        if (!listResource || !boardIdSchema.safeParse(listResource.boardId).success) {
          throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        const boardId = listResource.boardId;
        if (!await tx.lockBoard(boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.update',
          target: { kind: 'card', cardId: data.id, expectedBoardId: boardId },
        }, async context => {
          if (context.boardId !== boardId) throw new BoardAuthorizationError(403);
          if (!tx.updateDescription) {
            throw new CardCreateError(500, 'INTERNAL_ERROR', 'Không thể cập nhật mô tả thẻ.');
          }
          return tx.updateDescription(data.id, data.description);
        });
      });
    },

    /** Cập nhật hoặc xóa hạn chót (Due date) của thẻ (PBI-017). */
    async updateDueDate(
      actor: AuthenticatedActor | null | undefined,
      cardId: unknown,
      inputDueDate: unknown,
    ): Promise<CardRecord<Key> & { isOverdue: boolean }> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);

      const parsedCardId = cardIdParamSchema.safeParse({ id: cardId });
      if (!parsedCardId.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'ID thẻ không hợp lệ.');
      }

      const parsedBody = cardDueDateBodySchema.safeParse({ dueDate: inputDueDate });
      if (!parsedBody.success) {
        const issue = parsedBody.error.issues[0];
        throw new CardCreateError(400, 'VALIDATION_ERROR', issue?.message ?? 'Định dạng ngày giờ không hợp lệ.');
      }

      const dueDate = parsedBody.data.dueDate ? new Date(parsedBody.data.dueDate) : null;

      const committed = await (repository as CardRepository<Key>).transaction(async tx => {
        // 1. Tìm thẻ
        const cardResource = await tx.resources.findCard(parsedCardId.data.id);
        if (!cardResource) {
          throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }

        // 2. Tìm danh sách chứa thẻ để lấy boardId & tiêu đề
        const listResource = await tx.resources.findList(cardResource.listId);
        if (!listResource || !boardIdSchema.safeParse(listResource.boardId).success) {
          throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        const boardId = listResource.boardId;

        // 3. Khóa board để serialize
        if (!await tx.lockBoard(boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }

        // 4. Phân quyền: chỉ Admin/Member mới được sửa thẻ (Observer bị chặn)
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.update',
          target: { kind: 'card', cardId: parsedCardId.data.id, expectedBoardId: boardId },
        }, async context => {
          if (context.boardId !== boardId) throw new BoardAuthorizationError(403);

          if (!tx.updateDueDate) {
            throw new CardCreateError(500, 'INTERNAL_ERROR', 'Không thể cập nhật hạn chót thẻ.');
          }

          const updated = await tx.updateDueDate(parsedCardId.data.id, dueDate);
          const rawTitle = (updated as { listTitle?: string }).listTitle ?? (listResource as { title?: string }).title ?? '';
          const listTitle = rawTitle.trim().toLowerCase();
          const isDone = listTitle === 'done' || listTitle === 'hoàn thành';
          const isOverdue = Boolean(dueDate && dueDate.getTime() < Date.now() && !isDone);

          return {
            boardId: context.boardId,
            record: { ...updated, isOverdue },
          };
        });
      });

      // Repository resolves only after COMMIT. Never convert an already persisted
      // mutation into an HTTP failure because best-effort notification failed.
      const { record, boardId } = committed;
      try {
        await events?.publish({
          boardId,
          cardId: record.id,
          dueDate: record.dueDate?.toISOString() ?? null,
          updatedAt: record.updatedAt.toISOString(),
        });
      } catch {
        // A reconnect/refetch recovers missed notifications.
      }
      return record;
    },

    /** Di chuyển thẻ sang danh sách khác hoặc thay đổi thứ tự trong cùng danh sách (PBI-012). */
    async move(actor: AuthenticatedActor | null | undefined, input: unknown): Promise<CardRecord<Key>> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);

      const parsed = cardMoveInputSchema.safeParse(input);
      if (!parsed.success) {
        const listIdIssue = parsed.error.issues.find(issue =>
          issue.path.includes('targetListId') || issue.path.includes('listId'));
        if (listIdIssue) {
          throw new CardMoveError(400, 'VALIDATION_ERROR', listIdIssue.message);
        }
        const prevNextIssue = parsed.error.issues.find(issue =>
          issue.path.includes('nextKey') || issue.path.includes('prevKey'));
        if (prevNextIssue) {
          throw new CardMoveError(400, 'VALIDATION_ERROR', prevNextIssue.message);
        }
        throw new CardMoveError(400, 'VALIDATION_ERROR', 'Dữ liệu di chuyển thẻ không hợp lệ.');
      }

      const data = parsed.data;
      const targetListId = data.targetListId ?? data.listId!;

      return (repository as CardRepository<Key>).transaction(async tx => {
        // 1. Tìm thẻ nguồn
        const cardResource = await tx.resources.findCard(data.id);
        if (!cardResource) {
          throw new CardMoveError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }

        // 2. Lấy boardId từ list hiện tại của thẻ
        const currentList = await tx.resources.findList(cardResource.listId);
        if (!currentList || !boardIdSchema.safeParse(currentList.boardId).success) {
          throw new CardMoveError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }
        const boardId = currentList.boardId;

        // 3. Khóa board để serialize
        if (!await tx.lockBoard(boardId)) {
          throw new CardMoveError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }

        // 4. Phân quyền: chỉ Admin/Member mới được di chuyển thẻ
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.move',
          target: { kind: 'card', cardId: data.id, expectedBoardId: boardId },
        }, async context => {
          if (context.boardId !== boardId) throw new BoardAuthorizationError(403);

          // 5. Tìm danh sách đích
          const targetList = await tx.resources.findList(targetListId);
          if (!targetList) {
            throw new CardMoveError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách đích.');
          }

          // 6. Chặn di chuyển sang board khác
          if (targetList.boardId !== boardId) {
            throw new CardMoveError(400, 'CROSS_BOARD_MOVE', 'Không thể di chuyển thẻ sang bảng khác.');
          }

          // 7. Tính toán position mới
          let newPosition: Key;
          if (data.position !== undefined && data.position !== null) {
            newPosition = data.position as Key;
            if (!allocator.isValid(newPosition)) throw moveOrderUnavailable();
          } else {
            if (!allocator.allocateBetween) {
              throw moveOrderUnavailable();
            }
            const prevKey = (data.prevKey ?? null) as Key | null;
            const nextKey = (data.nextKey ?? null) as Key | null;
            if (prevKey !== null && nextKey !== null) {
              const comp = allocator.compare(prevKey, nextKey);
              if (comp >= 0) {
                throw new CardMoveError(400, 'VALIDATION_ERROR', 'prevKey phải nhỏ hơn nextKey');
              }
            }
            try {
              newPosition = await allocator.allocateBetween(prevKey, nextKey);
            } catch {
              throw moveOrderUnavailable();
            }
            if (!allocator.isValid(newPosition)) throw moveOrderUnavailable();
          }

          // 8. Cập nhật thẻ (list_id + position + updated_at)
          if (!tx.moveCard) {
            throw new CardMoveError(500, 'INTERNAL_ERROR', 'Không thể di chuyển thẻ.');
          }
          return tx.moveCard({ cardId: data.id, listId: targetListId, position: newPosition });
        });
      });
    },

    async deleteArchived(actor: AuthenticatedActor, cardId: string): Promise<string> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) throw new BoardAuthorizationError(401);
      const parsed = cardIdParamSchema.safeParse({ id: cardId });
      if (!parsed.success) throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
      const id = parsed.data.id;

      return (repository as CardRepository<Key>).transaction(async tx => {
        const card = await tx.resources.findCard(id);
        if (!card) throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        const list = await requireList(tx, card.listId);
        if (!await tx.lockBoard(list.boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }
        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.delete',
          target: { kind: 'card', cardId: id, expectedBoardId: list.boardId },
        }, async context => {
          if (!tx.deleteArchivedCard) throw new Error('deleteArchivedCard is not implemented on transaction');
          if (!await tx.deleteArchivedCard(id, context.boardId)) {
            throw new CardCreateError(409, 'CARD_NOT_ARCHIVED', 'Hãy lưu trữ thẻ trước khi xóa vĩnh viễn.');
          }
          return context.boardId;
        });
      });
    },

    async setArchived(actor: AuthenticatedActor, cardId: string, isArchived: boolean): Promise<CardRecord<Key>> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) {
        throw new BoardAuthorizationError(401);
      }

      const idParsed = cardIdParamSchema.safeParse({ id: cardId });
      if (!idParsed.success) {
        throw new CardCreateError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
      }

      return (repository as CardRepository<Key>).transaction(async tx => {
        const card = await tx.resources.findCard(idParsed.data.id);
        if (!card) {
          throw new CardCreateError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }

        const list = await tx.resources.findList(card.listId);
        if (!list) {
          if (!isArchived) {
            throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không thể khôi phục thẻ. List ban đầu không còn tồn tại.');
          }
          throw new CardCreateError(404, 'LIST_NOT_FOUND', 'Không tìm thấy danh sách.');
        }

        if (!boardIdSchema.safeParse(list.boardId).success || !await tx.lockBoard(list.boardId)) {
          throw new CardCreateError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
        }

        return createBoardAuthorization(tx).runAuthorized({
          actor: identity.data,
          action: 'card.update',
          target: { kind: 'card', cardId: idParsed.data.id, expectedBoardId: list.boardId },
        }, async context => {
          if (context.boardId !== list.boardId) throw new BoardAuthorizationError(403);
          if (!tx.updateArchived) {
            throw new Error('updateArchived is not implemented on transaction');
          }
          return tx.updateArchived(idParsed.data.id, isArchived);
        });
      });
    },
  };
}
