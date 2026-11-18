/** Supplied only by trusted backend authentication, never deserialized from a request. */
export interface AuthenticatedActor { readonly userId: string }

export const BOARD_ROLES = ['Admin', 'Member', 'Observer'] as const;
export type BoardRole = typeof BOARD_ROLES[number];

export const BOARD_ACTIONS = [
  'board.read', 'board.delete', 'board.member.add', 'board.member.remove',
  'list.read', 'list.create', 'list.update', 'list.delete',
  'card.read', 'card.create', 'card.update', 'card.move', 'card.delete',
] as const;
export type BoardAction = typeof BOARD_ACTIONS[number];

export interface BoardRoleReader {
  findRole(input: { userId: string; boardId: string }): Promise<{
    userId: string; boardId: string; role: string;
  } | null>;
}

export interface BoardResourceReader {
  findList(listId: string): Promise<{ id: string; boardId: string } | null>;
  findCard(cardId: string): Promise<{ id: string; listId: string } | null>;
  isBoardArchived?(boardId: string): Promise<boolean>;
}

export type BoardTarget =
  | { kind: 'board'; boardId: string }
  | { kind: 'list'; listId: string; expectedBoardId?: string }
  | { kind: 'card'; cardId: string; expectedBoardId?: string };

/** Targets are resource selectors, not proof of ownership. Their kind is checked at runtime. */
export interface BoardPermissionRequest {
  actor: AuthenticatedActor | null | undefined;
  action: BoardAction;
  target: BoardTarget;
}

export interface AuthorizedBoard {
  readonly userId: string;
  readonly boardId: string;
  readonly role: BoardRole;
  readonly action: BoardAction;
}

export interface BoardAuthorization {
  assertAllowed(input: BoardPermissionRequest): Promise<AuthorizedBoard>;
  /** Executes the callback only after service-level authorization succeeds. */
  runAuthorized<T>(input: BoardPermissionRequest, operation: (context: AuthorizedBoard) => Promise<T>): Promise<T>;
}
