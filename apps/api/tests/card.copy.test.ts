import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { BoardRole } from '../src/authorization/contracts.js';
import type { CardCreateTransaction } from '../src/cards/card.contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import { createCardService, type CardRepository } from '../src/cards/card.service.js';

function fixture(sourceRole: BoardRole | null = 'Member', targetRole: BoardRole | null = 'Member') {
  const actor = { userId: randomUUID() };
  const sourceBoardId = randomUUID();
  const boardId = randomUUID();
  const sourceListId = randomUUID();
  const listId = randomUUID();
  const id = randomUUID();
  const input = { id, boardId, listId, title: '  Bản sao  ', index: 1, keepComments: true };
  const copy = vi.fn<NonNullable<CardCreateTransaction<string>['insertCardCopy']>>(async data => ({
    card: { id: randomUUID(), listId, title: data.title, position: data.position, createdAt: new Date(0), updatedAt: new Date(0) }, labelIds: [],
  }));
  const lockBoard = vi.fn(async (_boardId: string) => true);
  const tx: CardCreateTransaction<string> = {
    roles: { findRole: async query => {
      const role = query.boardId === sourceBoardId ? sourceRole : targetRole;
      return role ? { ...query, role } : null;
    } },
    resources: {
      findCard: async cardId => cardId === id ? { id, listId: sourceListId } : null,
      findList: async id => id === sourceListId ? { id, boardId: sourceBoardId } : id === listId ? { id, boardId } : null,
    },
    lockBoard,
    getCardStats: vi.fn(),
    insertCard: vi.fn(),
    getCopyPositions: async () => [
      { position: 'a0', isArchived: false }, { position: 'a1', isArchived: true }, { position: 'a2', isArchived: false },
    ],
    insertCardCopy: copy,
  };
  const repo: CardRepository<string> = { transaction: async work => work(tx) };
  return { service: createCardService(repo, createFractionalCardKeyAllocator()), actor, input, sourceBoardId, lockBoard, copy };
}

it('locks both boards in order and copies into the requested visible slot without colliding with an archived card', async () => {
  const { service, actor, input, sourceBoardId, lockBoard, copy } = fixture();
  const { card } = await service.copy(actor, input);
  expect(lockBoard.mock.calls.flat()).toEqual([sourceBoardId, input.boardId].sort());
  expect(copy).toHaveBeenCalledWith(expect.objectContaining({ sourceId: input.id, sourceBoardId, boardId: input.boardId,
    listId: input.listId, title: 'Bản sao', keepComments: true }));
  expect(card.position > 'a1' && card.position < 'a2').toBe(true);
});

it.each([[null, 'Member'], ['Member', 'Observer']] as const)('requires source read and destination create permissions (%s / %s)', async (source, target) => {
  const { service, actor, input, copy } = fixture(source, target);
  await expect(service.copy(actor, input)).rejects.toMatchObject({ statusCode: 403 });
  expect(copy).not.toHaveBeenCalled();
});
