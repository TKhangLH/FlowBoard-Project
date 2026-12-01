import type { BoardResourceReader, BoardRoleReader } from '../authorization/contracts.js';

/** Representation, alphabet and production fractional algorithm are still pending.
 * Keys must be JSON-safe and non-null/non-undefined; null is the empty sentinel.
 */
export interface CardKeyAllocator<Key> {
  isValid(value: unknown): value is Key;
  /** Negative / zero / positive, finite; must match the DB ordering exactly. */
  compare(left: Key, right: Key): number;
  /** null means empty List. Must return a valid key strictly after lastKey. */
  allocateAfter(lastKey: Key | null): Promise<Key>;
  /**
   * Allocates a key strictly between prevKey and nextKey:
   * - prevKey === null && nextKey === null: returns initial key ('a0')
   * - prevKey !== null && nextKey === null: returns key strictly after prevKey
   * - prevKey === null && nextKey !== null: returns key strictly before nextKey
   * - prevKey !== null && nextKey !== null: returns key strictly between prevKey and nextKey
   */
  allocateBetween?(prevKey: Key | null, nextKey: Key | null): Promise<Key>;
  /**
   * Rebalances a list of items to clean, well-spaced keys starting from 'a0', 'a1', ...
   * Used when fractional length grows too long or when boundary is reached.
   */
  rebalance?(count: number): Key[];
}

export interface FractionalCardKeyAllocator<Key> extends CardKeyAllocator<Key> {
  allocateBetween(prevKey: Key | null, nextKey: Key | null): Promise<Key>;
  rebalance(count: number): Key[];
}

export interface CardRecord<Key> {
  id: string;
  listId: string;
  title: string;
  description?: string | null;
  position: Key;
  dueDate?: Date | null;
  isArchived?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Future HTTP adapter explicitly selects these fields and serializes dates. */
export interface CardDto<Key> {
  id: string;
  listId: string;
  title: string;
  description?: string | null;
  position: Key;
  dueDate: string | null;
  isOverdue?: boolean;
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CardCreateTransaction<Key> {
  /** Both readers MUST use this transaction's client, without cached grants. */
  roles: BoardRoleReader;
  resources: BoardResourceReader;
  /** SELECT Board FOR UPDATE, held to commit/rollback; same lock as 009 writers.
   * false means missing Board. No List lock may be taken before this Board lock.
   */
  lockBoard(boardId: string): Promise<boolean>;
  /** Scoped to both IDs; count and greatest key read AFTER Board lock + guard.
   * lastKey is null iff count is zero. DB ordering must match allocator.compare.
   */
  getCardStats(boardId: string, listId: string): Promise<{ count: number; lastKey: Key | null }>;
  /** Insert into the revalidated List/Board only. Return the persisted record.
   * Enforce FK and unique(List, position), never silently overwrite/reorder.
   */
  insertCard(input: { boardId: string; listId: string; title: string; position: Key; dueDate?: Date }): Promise<CardRecord<Key>>;
  getCopyPositions?(boardId: string, listId: string): Promise<Array<{ position: Key; isArchived: boolean }> | null>;
  insertCardCopy?(input: {
    sourceId: string; sourceBoardId: string; boardId: string; listId: string; title: string; position: Key; keepComments: boolean;
  }): Promise<{ card: CardRecord<Key>; labelIds: string[] } | null>;
}

export interface CardCreateRepository<Key> {
  /** One client/transaction for ALL reads, lock, guard and write; rollback on error.
   * Resolve only after COMMIT succeeds. No automatic retry with stale reads/keys.
   */
  transaction<T>(work: (tx: CardCreateTransaction<Key>) => Promise<T>): Promise<T>;
}

/** Error codes cho thao tác di chuyển thẻ (PBI-012). */
export type CardMoveErrorCode =
  | 'VALIDATION_ERROR'
  | 'CARD_NOT_FOUND'
  | 'LIST_NOT_FOUND'
  | 'BOARD_NOT_FOUND'
  | 'CROSS_BOARD_MOVE'
  | 'ORDER_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export class CardMoveError extends Error {
  constructor(
    public readonly statusCode: 400 | 404 | 500,
    public readonly code: CardMoveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CardMoveError';
  }
}

/** Transaction capabilities mở rộng cho thao tác di chuyển thẻ. */
export interface CardMoveTransaction<Key> extends CardCreateTransaction<Key> {
  /** Cập nhật tiêu đề thẻ (giữ lại cho tương thích với CardTransaction). */
  updateTitle?(cardId: string, title: string): Promise<CardRecord<Key>>;
  updateDescription?(cardId: string, description: string): Promise<CardRecord<Key>>;
  /** Cập nhật list_id và position của thẻ trong cùng transaction. Trả về record đã persist. */
  moveCard(input: { cardId: string; listId: string; position: Key }): Promise<CardRecord<Key>>;
  /** Cập nhật due_date của thẻ. Trả về record đã persist (PBI-017). */
  updateDueDate?(cardId: string, dueDate: Date | null): Promise<CardRecord<Key> & { listTitle?: string }>;
  /** Cập nhật trạng thái lưu trữ is_archived của thẻ (PBI-035). */
  updateArchived?(cardId: string, isArchived: boolean): Promise<CardRecord<Key>>;
  deleteArchivedCard?(cardId: string, boardId: string): Promise<boolean>;
}

export interface CardMoveRepository<Key> {
  transaction<T>(work: (tx: CardMoveTransaction<Key>) => Promise<T>): Promise<T>;
}
