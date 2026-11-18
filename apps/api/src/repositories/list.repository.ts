// Ports only. No database or authorization implementation is provided here.
export type ListAction = 'list.create' | 'list.update' | 'list.delete';

export interface ListRecord {
  id: string;
  boardId: string;
  title: string;
  position: number;
  isArchived?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListTransaction {
  /** Serialize List mutations for this Board; false means Board does not exist. */
  lockBoard(boardId: string): Promise<boolean>;
  findList(boardId: string, listId: string): Promise<ListRecord | null>;
  findListById?(listId: string): Promise<ListRecord | null>;
  /** Compare trimmed titles case-sensitively; optionally exclude the renamed List. */
  titleExists(boardId: string, title: string, excludeListId?: string): Promise<boolean>;
  getBoardListStats(boardId: string): Promise<{ count: number; maxPosition: number | null }>;
  createList(input: { boardId: string; title: string; position: number }): Promise<ListRecord>;
  updateTitle(boardId: string, listId: string, title: string): Promise<ListRecord>;
  updateArchived?(boardId: string, listId: string, isArchived: boolean): Promise<ListRecord>;
  countCards(boardId: string, listId: string): Promise<number>;
  /** Delete a List and cascade its Cards after explicit confirmation. */
  deleteListAndCards(boardId: string, listId: string): Promise<void>;
  /** Atomically delete only an empty List, including concurrent Card inserts. */
  deleteEmptyList(boardId: string, listId: string): Promise<'deleted' | 'not-empty'>;
}

export interface ListRepository {
  /** One transaction; rollback on any thrown error. Lock held until completion. */
  transaction<T>(work: (tx: ListTransaction) => Promise<T>): Promise<T>;
}

export interface BoardAuthorization {
  /** Consult authoritative Board permissions in the same transaction context.
   * Throw on missing Board/access denial; never infer permission from Workspace.
   * Coordinate permission revocation concurrency with the authorization owner.
   */
  assertPermission(tx: ListTransaction, input: {
    actorId: string;
    boardId: string;
    action: ListAction;
  }): Promise<void>;
}
