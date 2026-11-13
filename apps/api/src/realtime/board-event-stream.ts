import { PassThrough } from 'node:stream';
import type { CardEventHub, DueDateEvent } from './card-events.js';

export const HEARTBEAT_MS = 15_000;
export const MAX_PENDING_EVENTS = 32;
export const STREAM_BUFFER_BYTES = 16_384;

/** Bounded queue, one authorization check at a time, no unbounded promise chain. */
export function createBoardEventStream(options: {
  hub: CardEventHub;
  boardId: string;
  expiresAt: number;
  now: () => Date;
  checkAccess: () => Promise<void>;
  onClose: () => void;
}) {
  const stream = new PassThrough({ highWaterMark: STREAM_BUFFER_BYTES });
  const pending: DueDateEvent[] = [];
  let closed = false;
  let checking = false;
  let heartbeatPending = false;
  let heartbeat: ReturnType<typeof setInterval>;
  let expiry: ReturnType<typeof setTimeout>;
  let unsubscribe = () => {};

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(expiry);
    unsubscribe();
    pending.length = 0;
    stream.destroy();
    options.onClose();
  }

  function write(frame: string) {
    // Disconnect on backpressure. Reconnect/refetch is safer than retaining an
    // arbitrarily slow client's events. PassThrough and HTTP buffers are bounded.
    if (!closed && !stream.write(frame)) close();
  }

  async function pump() {
    if (closed || checking) return;
    checking = true;
    try {
      while (!closed && (pending.length > 0 || heartbeatPending)) {
        const event = pending.shift();
        if (!event) heartbeatPending = false;
        await options.checkAccess();
        if (closed) return;
        if (options.now().getTime() >= options.expiresAt) { close(); return; }
        write(event
          ? `id: ${event.eventId}\nevent: card.dueDate.updated\ndata: ${JSON.stringify(event)}\n\n`
          : ': heartbeat\n\n');
      }
    } catch {
      // Fail closed on expired/deleted identity, lost membership or DB errors.
      close();
    } finally {
      checking = false;
    }
  }

  unsubscribe = options.hub.subscribe(options.boardId, event => {
    if (closed) return;
    if (pending.length >= MAX_PENDING_EVENTS) { close(); return; }
    pending.push(event);
    void pump();
  });
  heartbeat = setInterval(() => { heartbeatPending = true; void pump(); }, HEARTBEAT_MS);
  heartbeat.unref();
  function scheduleExpiry() {
    const remaining = options.expiresAt - options.now().getTime();
    expiry = setTimeout(() => {
      if (options.now().getTime() >= options.expiresAt) close();
      else scheduleExpiry();
    }, Math.max(0, Math.min(remaining, 2_147_483_647)));
    expiry.unref();
  }
  scheduleExpiry();
  stream.once('close', close);
  stream.once('error', close);
  write(': connected\nretry: 3000\n\n');
  return { stream, close };
}
