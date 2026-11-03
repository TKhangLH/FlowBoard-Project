import { CardMoveError } from './card.contracts.js';
import type { CardKeyAllocator, CardMoveTransaction } from './card.contracts.js';

/** Called only for a representable-key boundary, under the existing Board lock.
 * Keep the moved Card's final slot vacant until moveCard updates its membership. */
export async function rebalanceMove<Key>(
  tx: Pick<CardMoveTransaction<Key>, 'getOrderedCards' | 'updateCardPositions'>,
  allocator: CardKeyAllocator<Key>,
  input: { boardId: string; listId: string; cardId: string; prevKey: Key | null; nextKey: Key | null },
): Promise<Key> {
  const unavailable = () => new CardMoveError(500, 'ORDER_UNAVAILABLE', 'Không thể cấp thứ tự thẻ.');
  if (!tx.getOrderedCards || !tx.updateCardPositions || !allocator.rebalance) throw unavailable();

  const cards = await tx.getOrderedCards(input.boardId, input.listId);
  if (new Set(cards.map(card => card.id)).size !== cards.length) throw unavailable();
  for (let i = 0; i < cards.length; i++) {
    if (cards[i].listId !== input.listId || !allocator.isValid(cards[i].position)) throw unavailable();
    if (i > 0 && !(allocator.compare(cards[i - 1].position, cards[i].position) < 0)) throw unavailable();
  }
  const remaining = cards.filter(card => card.id !== input.cardId);
  const slot = input.nextKey === null ? remaining.length
    : remaining.findIndex(card => allocator.compare(card.position, input.nextKey!) === 0);
  const actualPrevious = remaining[slot - 1]?.position ?? null;
  // Resolve the insertion slot BEFORE changing keys. Never reuse stale client keys.
  if (slot < 0 || (input.prevKey === null ? actualPrevious !== null
    : actualPrevious === null || allocator.compare(actualPrevious, input.prevKey) !== 0)) {
    throw new CardMoveError(400, 'VALIDATION_ERROR', 'Thứ tự thẻ đã thay đổi. Hãy tải lại bảng.');
  }

  const positions = allocator.rebalance(remaining.length + 1);
  if (positions.length !== remaining.length + 1) throw unavailable();
  for (let i = 0; i < positions.length; i++) {
    if (!allocator.isValid(positions[i]) || (i > 0 && !(allocator.compare(positions[i - 1], positions[i]) < 0))) {
      throw unavailable();
    }
  }

  // Parking keys must exceed BOTH the old and final ranges: an immediate unique
  // index rejects a direct swap, even inside a transaction. Allocate before writes.
  let last = positions[positions.length - 1];
  const oldLast = cards.at(-1)?.position;
  if (oldLast !== undefined && allocator.compare(oldLast, last) > 0) last = oldLast;
  const temporary: { cardId: string; position: Key }[] = [];
  for (const card of cards) {
    const next = await allocator.allocateAfter(last);
    if (!allocator.isValid(next) || !(allocator.compare(next, last) > 0)) throw unavailable();
    temporary.push({ cardId: card.id, position: next });
    last = next;
  }
  await tx.updateCardPositions(input.boardId, input.listId, temporary);
  await tx.updateCardPositions(input.boardId, input.listId, remaining.map((card, index) => ({
    cardId: card.id, position: positions[index < slot ? index : index + 1],
  })));
  return positions[slot];
}
