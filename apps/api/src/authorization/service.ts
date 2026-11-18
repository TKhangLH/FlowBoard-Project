import type { AuthorizedBoard, BoardAction, BoardAuthorization, BoardPermissionRequest,
  BoardResourceReader, BoardRoleReader, BoardTarget } from './contracts.js';
import { canBoardAction, isBoardAction, isBoardRole } from './policy.js';

export class BoardAuthorizationError extends Error {
  constructor(public readonly statusCode: 401 | 403 | 503, message?: string) {
    super(message ?? (statusCode === 401 ? 'Unauthorized' : statusCode === 403 ? 'Forbidden' : 'Authorization unavailable'));
    this.name = 'BoardAuthorizationError';
  }
}
const validId = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value === value.trim();
const deny = () => new BoardAuthorizationError(403);

// card.create targets its parent List; list.create targets its parent Board.
const targetKinds: Readonly<Record<BoardAction, BoardTarget['kind']>> = {
  'board.read': 'board', 'board.delete': 'board', 'board.member.add': 'board', 'board.member.remove': 'board',
  'list.read': 'list', 'list.create': 'board', 'list.update': 'list', 'list.delete': 'list',
  'card.read': 'card', 'card.create': 'list', 'card.move': 'card', 'card.update': 'card', 'card.delete': 'card',
};

export function createBoardAuthorization(readers: { roles: BoardRoleReader; resources: BoardResourceReader }): BoardAuthorization {
  async function read<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); }
    catch { throw new BoardAuthorizationError(503); }
  }
  async function resolveBoard(target: BoardTarget): Promise<string> {
    if (target.kind === 'board') {
      if (!validId(target.boardId)) throw deny();
      return target.boardId;
    }
    if (target.expectedBoardId !== undefined && !validId(target.expectedBoardId)) throw deny();
    let listId: string;
    if (target.kind === 'card') {
      if (!validId(target.cardId)) throw deny();
      const card = await read(() => readers.resources.findCard(target.cardId));
      if (!card || card.id !== target.cardId || !validId(card.listId)) throw deny();
      listId = card.listId;
    } else {
      if (!validId(target.listId)) throw deny();
      listId = target.listId;
    }
    const list = await read(() => readers.resources.findList(listId));
    if (!list || list.id !== listId || !validId(list.boardId)) throw deny();
    if (target.expectedBoardId !== undefined && list.boardId !== target.expectedBoardId) throw deny();
    return list.boardId;
  }
  async function assertAllowed(input: BoardPermissionRequest): Promise<AuthorizedBoard> {
    if (!input?.actor || !validId(input.actor.userId)) throw new BoardAuthorizationError(401);
    if (!isBoardAction(input.action) || !input.target || input.target.kind !== targetKinds[input.action]) throw deny();
    const boardId = await resolveBoard(input.target);
    const userId = input.actor.userId;
    const membership = await read(() => readers.roles.findRole({ userId, boardId }));
    if (!membership || membership.userId !== userId || membership.boardId !== boardId ||
      !isBoardRole(membership.role) || !canBoardAction(membership.role, input.action)) throw deny();
    const isReadAction = input.action === 'board.read' || input.action === 'list.read' || input.action === 'card.read';
    if (readers.resources.isBoardArchived && !isReadAction && input.action !== 'board.delete') {
      const archived = await read(() => readers.resources.isBoardArchived!(boardId));
      if (archived) {
        throw new BoardAuthorizationError(403, 'Board này đã được lưu trữ');
      }
    }
    return Object.freeze({ userId, boardId, role: membership.role, action: input.action });
  }
  return {
    assertAllowed,
    async runAuthorized(input, operation) { return operation(await assertAllowed(input)); },
  };
}
