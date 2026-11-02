import { z } from 'zod';
import type { AuthenticatedActor } from '../authorization/contracts.js';
import { BoardAuthorizationError, createBoardAuthorization } from '../authorization/service.js';
import type { CardCreateRepository, CardCreateTransaction, CardKeyAllocator, CardRecord } from './card.contracts.js';
import { CARD_MAX_LIMIT, cardCreateInputSchema, cardUpdateInputSchema } from './card.schema.js';

export type CardErrorCode = 'VALIDATION_ERROR' | 'LIST_NOT_FOUND' | 'BOARD_NOT_FOUND'
  | 'CARD_NOT_FOUND' | 'CARD_LIMIT_REACHED' | 'CARD_ORDER_UNAVAILABLE' | 'INTERNAL_ERROR';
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
}

export type CardRepository<Key> = {
  transaction<T>(work: (tx: CardTransaction<Key>) => Promise<T>): Promise<T>;
};

const actorSchema = z.object({ userId: z.string().uuid().transform(value => value.toLowerCase()) }).strict();
const boardIdSchema = z.string().uuid();
const orderUnavailable = () => new CardCreateError(503, 'CARD_ORDER_UNAVAILABLE', 'Không thể cấp thứ tự thẻ.');

export function createCardService<Key>(
  repository: CardCreateRepository<Key> | CardRepository<Key>,
  allocator: CardKeyAllocator<Key>,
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
      return repository.transaction(async tx => {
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
          return tx.insertCard({ boardId: context.boardId, listId: data.listId, title: data.title, position });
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
  };
}
