import { randomUUID } from 'node:crypto';

export interface DueDateEvent {
  readonly eventId: string;
  readonly boardId: string;
  readonly cardId: string;
  readonly dueDate: string | null;
  readonly updatedAt: string;
}

type Listener = (event: DueDateEvent) => void | Promise<void>;
export interface DueDatePublisher {
  publish(input: Omit<DueDateEvent, 'eventId'>): void | Promise<void>;
}

/** One hub per app/process. Delivery is best effort; clients refetch on reconnect. */
export function createCardEventHub() {
  const boards = new Map<string, Set<Listener>>();
  return {
    subscribe(boardId: string, listener: Listener) {
      const listeners = boards.get(boardId) ?? new Set<Listener>();
      boards.set(boardId, listeners);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && boards.get(boardId) === listeners) boards.delete(boardId);
      };
    },
    publish(input: Omit<DueDateEvent, 'eventId'>) {
      const event: DueDateEvent = Object.freeze({ ...input, eventId: randomUUID() });
      // Snapshot so listeners added during delivery only receive future events.
      const listeners = Array.from(boards.get(event.boardId) ?? []);
      for (const listener of listeners) {
        try {
          // Never wait for network clients or allow rejected listeners to escape.
          void Promise.resolve(listener(event)).catch(() => {});
        } catch {
          // A broken listener must not affect persistence or other listeners.
        }
      }
    },
    subscriberCount(boardId: string) { return boards.get(boardId)?.size ?? 0; },
  };
}

export type CardEventHub = ReturnType<typeof createCardEventHub>;
