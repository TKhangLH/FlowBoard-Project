import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { BoardTarget } from '../../src/authorization/contracts.js';
import { BoardOperationError, notFound, type BoardOperationsRepository, type BoardOperationStore,
  type BoardRecord, type ListRecord, type CardRecord, type Operation } from '../../src/authorization/operations.js';

/** Behavioral storage fixture. No SQL engine, FK enforcement or real row locks. */
export class MemoryBoardOperations implements BoardOperationsRepository {
  boards = new Map<string, BoardRecord>();
  lists = new Map<string, ListRecord>();
  cards = new Map<string, CardRecord>();
  members = new Map<string, { userId: string; boardId: string; role: string }>();
  users = new Set<string>();
  failWrite = false;
  snapshot() { return structuredClone({ boards: this.boards, lists: this.lists, cards: this.cards, members: this.members }); }
  memberKey(boardId: string, userId: string) { return `${boardId}/${userId}`; }
  roles = { findRole: vi.fn(async ({ boardId, userId }: { boardId: string; userId: string }) =>
    this.members.get(this.memberKey(boardId, userId)) ?? null) };
  resources = {
    findList: vi.fn(async (id: string) => this.lists.get(id) ?? null),
    findCard: vi.fn(async (id: string) => this.cards.get(id) ?? null),
  };
  execute = vi.fn(async (boardId: string, target: BoardTarget, operation: Operation): Promise<unknown> => {
    if (this.failWrite) throw new Error('Synthetic write failure');
    switch (operation.type) {
      case 'readBoard': return this.boards.get(boardId);
      case 'deleteBoard': {
        this.boards.delete(boardId);
        for (const [key, member] of this.members) if (member.boardId === boardId) this.members.delete(key);
        for (const [id, list] of this.lists) if (list.boardId === boardId) {
          for (const [cardId, card] of this.cards) if (card.listId === id) this.cards.delete(cardId);
          this.lists.delete(id);
        }
        return { id: boardId };
      }
      case 'addMember': {
        if (!this.users.has(operation.data.userId)) throw notFound();
        const key = this.memberKey(boardId, operation.data.userId);
        if (this.members.has(key)) throw new BoardOperationError(409, 'Already a Board member');
        const member = { boardId, ...operation.data }; this.members.set(key, member); return member;
      }
      case 'changeRole': {
        const key = this.memberKey(boardId, operation.data.userId);
        if (!this.members.has(key)) throw notFound();
        const member = { boardId, ...operation.data }; this.members.set(key, member); return member;
      }
      case 'removeMember': this.members.delete(this.memberKey(boardId, operation.data.userId)); return { userId: operation.data.userId };
      case 'createList': {
        const row = { id: randomUUID(), boardId, name: operation.data.name }; this.lists.set(row.id, row); return row;
      }
      case 'updateList':
      case 'deleteList': {
        if (target.kind !== 'list') throw new Error('Expected list target');
        const row = this.lists.get(target.listId); if (!row) throw notFound();
        if (operation.type === 'updateList') { row.name = operation.data.name; return row; }
        this.lists.delete(row.id);
        for (const [id, card] of this.cards) if (card.listId === row.id) this.cards.delete(id);
        return { id: row.id };
      }
      case 'createCard': {
        if (target.kind !== 'list') throw new Error('Expected list target');
        const row = { id: randomUUID(), listId: target.listId, name: operation.data.name, description: null };
        this.cards.set(row.id, row); return row;
      }
      case 'updateCard':
      case 'deleteCard': {
        if (target.kind !== 'card') throw new Error('Expected card target');
        const row = this.cards.get(target.cardId); if (!row) throw notFound();
        if (operation.type === 'updateCard') { row.description = operation.data.description; return row; }
        this.cards.delete(row.id); return { id: row.id };
      }
    }
  });
  async transaction<T>(_boardId: string, work: (store: BoardOperationStore) => Promise<T>): Promise<T> {
    const before = this.snapshot();
    try { return await work({ roles: this.roles, resources: this.resources,
      findBoard: async id => this.boards.get(id) ?? null, execute: this.execute }); }
    catch (error) { Object.assign(this, before); throw error; }
  }
}
