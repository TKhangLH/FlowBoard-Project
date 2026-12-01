import { randomUUID } from 'node:crypto';
import type { Client, Pool } from 'pg';
import type { BoardRealtimeHub, RealtimeMessage } from './board-realtime.js';

const channel = 'flowboard_realtime_v1';

export function startPostgresRealtime(
  hub: BoardRealtimeHub,
  pool: Pick<Pool, 'query'>,
  createListener: () => Client,
  reportError: () => void,
) {
  const origin = randomUUID();
  let connection: Client | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let recovering = true;
  // Serialize sends from this process, including eviction before related room events.
  let outbound = Promise.resolve();

  const disconnect = (client: Client) => {
    if (stopped || connection !== client) return;
    connection = undefined;
    recovering = true;
    reportError();
    void client.end().catch(() => {});
    retry = setTimeout(() => { void connect(); }, 1_000);
    retry.unref();
  };

  async function connect() {
    if (stopped) return;
    const client = createListener();
    connection = client;
    client.on('error', () => disconnect(client));
    client.on('end', () => disconnect(client));
    client.on('notification', notification => {
      if (connection !== client || notification.channel !== channel || !notification.payload) return;
      try {
        const envelope = JSON.parse(notification.payload) as { origin: string; message: RealtimeMessage };
        if (envelope.origin !== origin) hub.receive(envelope.message);
      } catch { reportError(); }
    });
    try {
      await client.connect();
      await client.query('LISTEN ' + channel);
      if (connection === client && recovering) {
        recovering = false;
        hub.receive({ kind: 'resync' });
      }
    } catch { disconnect(client); }
  }

  hub.setTransport(message => {
    let payload = JSON.stringify({ origin, message });
    if (Buffer.byteLength(payload) >= 8000) payload = JSON.stringify({ origin, message: { kind: 'resync' } });
    outbound = outbound.then(async () => {
      if (!stopped) await pool.query('SELECT pg_notify($1, $2)', [channel, payload]);
    }).catch(reportError);
  });
  void connect();

  return async () => {
    stopped = true;
    hub.setTransport();
    clearTimeout(retry);
    await connection?.end().catch(() => {});
    await outbound;
  };
}
