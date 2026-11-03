import { z } from 'zod';
import type { AuthenticatedActor, BoardAction, BoardResourceReader, BoardRole, BoardRoleReader, BoardTarget } from './contracts.js';
import { BOARD_ROLES } from './contracts.js';
import { createBoardAuthorization } from './service.js';

// User IDs are PostgreSQL UUIDs. Canonicalize their case before comparing self;
// PostgreSQL treats uppercase/lowercase UUID spellings as the same identity.
const id = z.string().trim().min(1).max(200).transform(value => value.toLowerCase());
const name = z.string().trim().min(1).max(100);
export const operationSchemas = {
  readBoard: z.object({}).strict(), deleteBoard: z.object({}).strict(),
  addMember: z.object({ userId: id, role: z.enum(BOARD_ROLES).default('Member') }).strict(),
  changeRole: z.object({ userId: id, role: z.enum(BOARD_ROLES) }).strict(),
  removeMember: z.object({ userId: id }).strict(),
  createList: z.object({ name }).strict(), updateList: z.object({ name }).strict(),
  deleteList: z.object({}).strict(), createCard: z.object({ name }).strict(),
  updateCard: z.object({ description: z.string().max(10000) }).strict(),
  deleteCard: z.object({}).strict(),
};
export type OperationName = keyof typeof operationSchemas;
export type Operation = { [K in OperationName]: { type: K; data: z.infer<typeof operationSchemas[K]> } }[OperationName];
export type BoardRecord = { id: string; name: string };
export type ListRecord = { id: string; boardId: string; name: string; position?: number };
export type CardRecord = { id: string; listId: string; name: string; description: string | null; position?: string };
export type BoardSnapshotCardRecord = { id: string; title: string; position: string };
export type BoardSnapshotListRecord = { id: string; title: string; position: number; cards: BoardSnapshotCardRecord[] };
export type BoardSnapshotRecord = {
  id: string;
  name: string;
  workspaceId?: string;
  description?: string | null;
  createdAt?: string;
  role: BoardRole;
  lists: BoardSnapshotListRecord[];
};
export interface BoardOperationStore {
  roles: BoardRoleReader;
  resources: BoardResourceReader;
  findBoard(boardId: string): Promise<BoardRecord | null>;
  execute(boardId: string, target: BoardTarget, operation: Operation): Promise<unknown>;
  readBoardSnapshot?(boardId: string, role: BoardRole): Promise<BoardSnapshotRecord>;
}
export interface BoardOperationsRepository {
  /** Serialize operations and membership changes using the same Board row lock. */
  transaction<T>(boardId: string, work: (store: BoardOperationStore) => Promise<T>): Promise<T>;
}
export class BoardOperationError extends Error {
  constructor(public readonly statusCode: 400 | 403 | 404 | 409, message: string) { super(message); }
}
export const notFound = () => new BoardOperationError(404, 'Not Found');

// Initial and replacement role assignment share the existing Admin-only permission.
const actions: Record<OperationName, BoardAction> = {
  readBoard: 'board.read', deleteBoard: 'board.delete', addMember: 'board.member.add',
  changeRole: 'board.member.add', removeMember: 'board.member.remove',
  createList: 'list.create', updateList: 'list.update', deleteList: 'list.delete',
  createCard: 'card.create', updateCard: 'card.update', deleteCard: 'card.delete',
};
export function createBoardOperations(repository: BoardOperationsRepository) {
  return {
    async readBoard(input: { actor: AuthenticatedActor | null; boardId: string }): Promise<BoardSnapshotRecord> {
      if (!input.actor?.userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
      const actor = input.actor;
      const target: BoardTarget = { kind: 'board', boardId: input.boardId };
      return repository.transaction(input.boardId, async store => {
        const board = await store.findBoard(input.boardId);
        if (!board) throw notFound();
        return createBoardAuthorization(store).runAuthorized({ actor, action: 'board.read', target }, async context => {
          if (context.boardId !== input.boardId) throw new BoardOperationError(403, 'Forbidden');
          if (store.readBoardSnapshot) {
            return store.readBoardSnapshot(context.boardId, context.role);
          }
          const raw = await store.execute(context.boardId, target, { type: 'readBoard', data: {} });
          const base = (raw && typeof raw === 'object' ? raw : board) as BoardRecord;
          return {
            id: base.id,
            name: base.name,
            role: context.role,
            lists: [],
          };
        });
      });
    },
    async run(input: { actor: AuthenticatedActor | null; boardId: string; target: BoardTarget; operation: Operation }) {
      if (!input.actor?.userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
      const actor = input.actor;
      return repository.transaction(input.boardId, async store => {
        // Business/API existence contract; malformed reader records and wrong Board
        // are still rejected by the existing guard.
        if (!await store.findBoard(input.boardId)) throw notFound();
        if (input.target.kind === 'list' && !await store.resources.findList(input.target.listId)) throw notFound();
        if (input.target.kind === 'card') {
          const card = await store.resources.findCard(input.target.cardId);
          if (!card || !await store.resources.findList(card.listId)) throw notFound();
        }
        return createBoardAuthorization(store).runAuthorized({ actor, action: actions[input.operation.type], target: input.target }, async context => {
          if (context.boardId !== input.boardId) throw new BoardOperationError(403, 'Forbidden');
          const parsed = operationSchemas[input.operation.type].safeParse(input.operation.data);
          if (!parsed.success) throw new BoardOperationError(400, 'Invalid operation data');
          const operation = { type: input.operation.type, data: parsed.data } as Operation;
          if (operation.type === 'removeMember' && operation.data.userId === actor.userId
            || operation.type === 'changeRole' && operation.data.userId === actor.userId && operation.data.role !== 'Admin') {
            throw new BoardOperationError(403, 'Admin cannot remove or demote themselves');
          }
          if (operation.type === 'changeRole' || operation.type === 'removeMember') {
            if (!await store.roles.findRole({ boardId: context.boardId, userId: operation.data.userId })) throw notFound();
          }
          return store.execute(context.boardId, input.target, operation);
        });
      });
    },
  };
}
