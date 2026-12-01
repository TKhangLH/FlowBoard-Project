import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Pool } from 'pg';

export type BoardRealtimeEventType =
  | 'board:details_changed'
  | 'card:created'
  | 'card:updated'
  | 'card:moved'
  | 'card:due_date_updated'
  | 'card:archived'
  | 'card:restored'
  | 'card:deleted'
  | 'list:created'
  | 'list:updated'
  | 'list:archived'
  | 'list:restored'
  | 'list:deleted'
  | 'comment:created'
  | 'comment:updated'
  | 'comment:deleted'
  | 'member:avatar_changed'
  | 'member:role_updated'
  | 'member:removed'
  | 'board:archived'
  | 'board:restored'
  | 'board:deleted';

export interface BoardRealtimeEvent {
  readonly eventId: string;
  readonly type: BoardRealtimeEventType;
  readonly boardId: string;
  readonly actorUserId: string;
  readonly clientId?: string;
  readonly timestamp: string;
  readonly payload: Record<string, unknown>;
}

export interface BoardRealtimePublishInput {
  type: BoardRealtimeEventType;
  boardId: string;
  actorUserId: string;
  clientId?: string;
  payload: Record<string, unknown>;
  timestamp?: string;
}

export interface BoardRealtimeEviction {
  readonly boardId: string;
  readonly userId: string;
  readonly actorUserId: string;
  readonly reason: 'member_removed' | 'board_deleted' | 'board_archived';
}

export interface UserRealtimeMessage {
  readonly userId: string;
  readonly payload: Record<string, unknown>;
}

export interface BoardResourceLookup {
  findMemberBoardIds?(userId: string): Promise<string[]>;
  findChecklistCardId?(id: string, item: boolean): Promise<string | null>;
  findBoardIdByCardId(cardId: string): Promise<string | null>;
  findBoardIdByCommentId(commentId: string): Promise<{ boardId: string; cardId: string } | null>;
}

export function extractClientId(headers: IncomingHttpHeaders | Record<string, unknown>): string | undefined {
  const raw = headers['x-client-id'] ?? headers['x-socket-id'];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return trimmed;
}

export function createDbBoardResourceLookup(pool: Pick<Pool, 'query'>): BoardResourceLookup {
  return {
    async findMemberBoardIds(userId) {
      const result = await pool.query<{ board_id: string }>(
        'SELECT board_id FROM board_members WHERE user_id = $1', [userId],
      );
      return result.rows.map(row => row.board_id);
    },
    async findChecklistCardId(id, item) {
      const query = item
        ? 'SELECT c.card_id FROM checklist_items i JOIN checklists c ON c.id=i.checklist_id WHERE i.id=$1'
        : 'SELECT card_id FROM checklists WHERE id=$1';
      const result = await pool.query<{ card_id: string }>(query, [id]);
      return result.rows[0]?.card_id ?? null;
    },
    async findBoardIdByCardId(cardId: string): Promise<string | null> {
      const res = await pool.query<{ board_id: string }>(
        `SELECT l.board_id
         FROM cards c
         JOIN lists l ON l.id = c.list_id
         WHERE c.id = $1`,
        [cardId],
      );
      return res.rows[0]?.board_id ?? null;
    },
    async findBoardIdByCommentId(commentId: string): Promise<{ boardId: string; cardId: string } | null> {
      const res = await pool.query<{ board_id: string; card_id: string }>(
        `SELECT l.board_id, cm.card_id
         FROM card_comments cm
         JOIN cards c ON c.id = cm.card_id
         JOIN lists l ON l.id = c.list_id
         WHERE cm.id = $1`,
        [commentId],
      );
      const row = res.rows[0];
      return row ? { boardId: row.board_id, cardId: row.card_id } : null;
    },
  };
}

type EventListener = (event: BoardRealtimeEvent) => void;
type EvictListener = (eviction: BoardRealtimeEviction) => void;
type UserMessageListener = (message: UserRealtimeMessage) => void;

export type RealtimeMessage =
  | { kind: 'board'; event: BoardRealtimeEvent }
  | { kind: 'user'; event: UserRealtimeMessage }
  | { kind: 'evict'; event: BoardRealtimeEviction }
  | { kind: 'catalog' }
  | { kind: 'resync' };

export function createBoardRealtimeHub(
  now: () => Date = () => new Date(),
  lookup?: BoardResourceLookup,
) {
  const boardListeners = new Map<string, Set<EventListener>>();
  const globalListeners = new Set<EventListener>();
  const evictListeners = new Set<EvictListener>();
  const userListeners = new Set<UserMessageListener>();

  const normalizeBoardId = (boardId: string) => boardId.trim().toLowerCase();

  let forward: ((message: RealtimeMessage) => void) | undefined;
  const catalogListeners = new Set<() => void>();
  const recoverListeners = new Set<() => void>();
  function deliver(message: RealtimeMessage) {
    if (message.kind === 'resync') {
      for (const listener of recoverListeners) listener();
      return;
    }
    if (message.kind === 'catalog') {
      for (const listener of catalogListeners) listener();
      return;
    }
    if (message.kind === 'user') {
      for (const listener of [...userListeners]) {
        try { listener(message.event); } catch { /* Isolate subscribers. */ }
      }
      return;
    }
    if (message.kind === 'evict') {
      for (const listener of [...evictListeners]) {
        try { listener(message.event); } catch { /* Isolate subscribers. */ }
      }
      return;
    }
    for (const listener of [...(boardListeners.get(message.event.boardId) ?? []), ...globalListeners]) {
      try { listener(message.event); } catch { /* Isolate subscribers. */ }
    }
  }

  function emit(message: RealtimeMessage) {
    deliver(message);
    forward?.(message);
  }

  return {
    subscribe(boardId: string, listener: EventListener): () => void {
      const key = normalizeBoardId(boardId);
      const set = boardListeners.get(key) ?? new Set<EventListener>();
      boardListeners.set(key, set);
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0 && boardListeners.get(key) === set) {
          boardListeners.delete(key);
        }
      };
    },

    subscribeAll(listener: EventListener): () => void {
      globalListeners.add(listener);
      return () => {
        globalListeners.delete(listener);
      };
    },

    onEvict(listener: EvictListener): () => void {
      evictListeners.add(listener);
      return () => {
        evictListeners.delete(listener);
      };
    },

    onUserEvent(listener: UserMessageListener): () => void {
      userListeners.add(listener);
      return () => {
        userListeners.delete(listener);
      };
    },

    setTransport(send?: (message: RealtimeMessage) => void) { forward = send; },
    receive: deliver,
    onResync(listener: () => void) {
      recoverListeners.add(listener);
      return () => { recoverListeners.delete(listener); };
    },
    onCatalogChanged(listener: () => void) {
      catalogListeners.add(listener);
      return () => { catalogListeners.delete(listener); };
    },
    notifyCatalogChanged() { emit({ kind: 'catalog' }); },
    notifyUser(userId: string, payload: Record<string, unknown>) {
      emit({ kind: 'user', event: { userId, payload } });
    },

    publish(input: BoardRealtimePublishInput): BoardRealtimeEvent {
      const boardId = normalizeBoardId(input.boardId);
      const event: BoardRealtimeEvent = Object.freeze({
        eventId: randomUUID(),
        type: input.type,
        boardId,
        actorUserId: input.actorUserId,
        ...(input.clientId ? { clientId: input.clientId } : {}),
        timestamp: input.timestamp ?? now().toISOString(),
        payload: input.payload,
      });

      emit({ kind: 'board', event });
      return event;
    },

    evictUserFromBoard(
      boardId: string,
      userId: string,
      actorUserId: string,
      reason: BoardRealtimeEviction['reason'] = 'member_removed',
    ): void {
      const eviction: BoardRealtimeEviction = Object.freeze({
        boardId: normalizeBoardId(boardId),
        userId,
        actorUserId,
        reason,
      });
      emit({ kind: 'evict', event: eviction });
    },

    async publishMemberAvatarChange(userId: string, clientId?: string) {
      const boardIds = await lookup?.findMemberBoardIds?.(userId) ?? [];
      for (const boardId of boardIds) {
        this.publish({ type: 'member:avatar_changed', boardId, actorUserId: userId, clientId,
          payload: { userId } });
      }
    },
    async findChecklistCardId(id: string, item: boolean) {
      return lookup?.findChecklistCardId?.(id, item).catch(() => null) ?? null;
    },
    async findBoardIdByCardId(cardId: string): Promise<string | null> {
      if (!lookup) return null;
      try {
        return await lookup.findBoardIdByCardId(cardId);
      } catch {
        return null;
      }
    },

    async findBoardIdByCommentId(commentId: string): Promise<{ boardId: string; cardId: string } | null> {
      if (!lookup) return null;
      try {
        return await lookup.findBoardIdByCommentId(commentId);
      } catch {
        return null;
      }
    },

    subscriberCount(boardId: string): number {
      return boardListeners.get(normalizeBoardId(boardId))?.size ?? 0;
    },
  };
}

export type BoardRealtimeHub = ReturnType<typeof createBoardRealtimeHub>;
