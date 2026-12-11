import { EventEmitter } from 'node:events';
import type { Client, Pool } from 'pg';
import { expect, it, vi } from 'vitest';
import { createBoardRealtimeHub } from '../src/realtime/board-realtime.js';
import { startPostgresRealtime } from '../src/realtime/postgres-realtime.js';

class Listener extends EventEmitter {
  connect = vi.fn(async () => {});
  query = vi.fn(async () => {});
  end = vi.fn(async () => {});
}

it('relays board, user, and eviction events once across independent hubs', async () => {
  const listeners = [new Listener(), new Listener()];
  const pool = {
    async query(_sql: string, [channel, payload]: string[]) {
      for (const listener of listeners) listener.emit('notification', { channel, payload });
    },
  } as unknown as Pick<Pool, 'query'>;
  const a = createBoardRealtimeHub();
  const b = createBoardRealtimeHub();
  const onLocal = vi.fn();
  const onBoard = vi.fn();
  const onUser = vi.fn();
  const onEvict = vi.fn();
  a.subscribeAll(onLocal);
  b.subscribeAll(onBoard);
  b.onUserEvent(onUser);
  b.onEvict(onEvict);
  const error = vi.fn();
  const stopA = startPostgresRealtime(a, pool, () => listeners[0] as unknown as Client, error);
  const stopB = startPostgresRealtime(b, pool, () => listeners[1] as unknown as Client, error);
  try {
    await vi.waitFor(() => expect(listeners[1].query).toHaveBeenCalledWith('LISTEN flowboard_realtime_v1'));
    const event = a.publish({ boardId: 'board', actorUserId: 'actor', type: 'card:created', payload: {} });
    a.notifyUser('recipient', { type: 'notification:new' });
    a.evictUserFromBoard('board', 'recipient', 'actor');
    await vi.waitFor(() => expect(onEvict).toHaveBeenCalledTimes(1));
    expect(onLocal).toHaveBeenCalledTimes(1);
    expect(onBoard).toHaveBeenCalledExactlyOnceWith(event);
    expect(onUser).toHaveBeenCalledExactlyOnceWith({ userId: 'recipient', payload: { type: 'notification:new' } });
    expect(error).not.toHaveBeenCalled();
  } finally {
    await Promise.all([stopA(), stopB()]);
  }
});

it('relays a resync when a multibyte payload exceeds the NOTIFY byte limit', async () => {
  const listener = new Listener();
  const sender = createBoardRealtimeHub();
  const receiver = createBoardRealtimeHub();
  const onLocal = vi.fn();
  const onRemote = vi.fn();
  const onResync = vi.fn();
  const reportError = vi.fn();
  sender.subscribeAll(onLocal);
  receiver.subscribeAll(onRemote);
  receiver.onResync(onResync);
  const query = vi.fn(async (_sql: string, [channel, payload]: string[]) => {
    listener.emit('notification', { channel, payload });
  });
  const stopReceiver = startPostgresRealtime(receiver, { query } as unknown as Pick<Pool, 'query'>,
    () => listener as unknown as Client, reportError);
  const stopSender = startPostgresRealtime(sender, { query } as unknown as Pick<Pool, 'query'>,
    () => new Listener() as unknown as Client, reportError);
  try {
    await vi.waitFor(() => expect(onResync).toHaveBeenCalledTimes(1));
    const event = sender.publish({
      boardId: 'board', actorUserId: 'actor', type: 'card:updated', payload: { title: 'ệ'.repeat(3000) },
    });
    await vi.waitFor(() => expect(onResync).toHaveBeenCalledTimes(2));

    expect(onLocal).toHaveBeenCalledExactlyOnceWith(event);
    expect(onRemote).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
    const payload = query.mock.calls[0][1][1];
    expect(Buffer.byteLength(payload)).toBeLessThan(8000);
    expect(JSON.parse(payload).message).toEqual({ kind: 'resync' });
    expect(reportError).not.toHaveBeenCalled();
  } finally {
    await Promise.all([stopSender(), stopReceiver()]);
  }
});

it.skipIf(process.env.PBI099_ALLOW_DISPOSABLE !== 'true')('delivers an event through a real disposable PostgreSQL listener', async () => {
  const { requireDisposableDatabase } = await import('./disposable-db-guard.js');
  const guarded = requireDisposableDatabase(process.env, {
    prefix: 'pbi099',
    envKeys: { allowDisposable: 'PBI099_ALLOW_DISPOSABLE', disposableId: 'PBI099_DISPOSABLE_ID', testDatabaseUrl: 'PBI099_TEST_DATABASE_URL' },
  });
  const pg = (await import('pg')).default;
  const config = { connectionString: guarded.connectionString, ssl: false, connectionTimeoutMillis: 3_000 };
  const pool = new pg.Pool(config);
  const a = createBoardRealtimeHub();
  const b = createBoardRealtimeHub();
  const ready = vi.fn();
  const received = vi.fn();
  b.onResync(ready);
  b.onUserEvent(received);
  const stopA = startPostgresRealtime(a, pool, () => new pg.Client(config), () => {});
  const stopB = startPostgresRealtime(b, pool, () => new pg.Client(config), () => {});
  try {
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));
    a.notifyUser('test-recipient', { type: 'notification:changed' });
    await vi.waitFor(() => expect(received).toHaveBeenCalledExactlyOnceWith({
      userId: 'test-recipient', payload: { type: 'notification:changed' },
    }));
  } finally {
    await Promise.all([stopA(), stopB()]);
    await pool.end();
  }
});
