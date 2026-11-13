import { get, type ClientRequest, type IncomingMessage } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCardEventHub, type DueDateEvent } from '../src/realtime/card-events.js';
import {
  createBoardEventStream, HEARTBEAT_MS, MAX_PENDING_EVENTS, STREAM_BUFFER_BYTES,
} from '../src/realtime/board-event-stream.js';
import { realtimeFixture } from './realtime.fixture.js';

const fixtures: Awaited<ReturnType<typeof realtimeFixture>>[] = [];
const clients: ClientRequest[] = [];
async function fixture() {
  const ctx = await realtimeFixture();
  fixtures.push(ctx);
  return ctx;
}
afterEach(async () => {
  for (const client of clients.splice(0)) client.destroy();
  await Promise.all(fixtures.splice(0).map(ctx => ctx.app.close()));
});

async function connect(ctx: Awaited<ReturnType<typeof realtimeFixture>>, boardId = ctx.boardId) {
  const base = ctx.app.server.listening ? ctx.app.listeningOrigin : await ctx.app.listen({ host: '127.0.0.1', port: 0 });
  return new Promise<{ response: IncomingMessage; text: () => string; closed: Promise<void>; stop: () => void }>((resolve, reject) => {
    const request = get(`${base}/api/boards/${boardId}/events`, { headers: ctx.headers }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('error', () => {});
      const closed = new Promise<void>(done => { response.once('close', done); });
      resolve({ response, text: () => body, closed, stop: () => request.destroy() });
    });
    clients.push(request);
    request.setTimeout(5000, () => request.destroy(new Error('Synthetic SSE test deadline')));
    request.on('error', reject);
  });
}
function events(text: string): DueDateEvent[] {
  return text.split('\n\n').filter(frame => frame.includes('event: card.dueDate.updated'))
    .map(frame => JSON.parse(frame.split('\n').find(line => line.startsWith('data: '))!.slice(6)));
}

describe('board SSE over actual HTTP with synthetic fixtures', () => {
  it.each(['Admin', 'Member', 'Observer'] as const)('%s can subscribe with Bearer and CORS; failures remain JSON', async role => {
    const ctx = await fixture();
    ctx.roles.set(ctx.boardId, role);
    const client = await connect(ctx);
    expect(client.response.statusCode).toBe(200);
    expect(client.response.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(client.response.headers['cache-control']).toContain('no-store');
    expect(client.response.headers['access-control-allow-origin']).toBe(ctx.headers.origin);
    await expect.poll(client.text).toContain(': connected\nretry: 3000\n\n');
    expect(ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(1);
    if (role === 'Observer') expect((await ctx.patch(null)).statusCode).toBe(403);
    expect(ctx.logLines.join('')).not.toContain(ctx.headers.authorization.slice('Bearer '.length));
  });

  it('rejects missing/expired auth, outsiders, invalid UUID and token query; allows Authorization preflight', async () => {
    const ctx = await fixture();
    const url = `/api/boards/${ctx.boardId}/events`;
    const missing = await ctx.app.inject({ url, headers: { accept: 'text/event-stream' } });
    expect(missing.statusCode).toBe(401);
    expect(missing.headers['content-type']).toContain('application/json');
    expect(missing.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    ctx.roles.delete(ctx.boardId);
    const outsider = await ctx.app.inject({ url, headers: ctx.headers });
    expect(outsider.statusCode).toBe(403);
    expect(outsider.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect((await ctx.app.inject({ url: '/api/boards/invalid/events', headers: ctx.headers })).statusCode).toBe(400);
    expect((await ctx.app.inject({ url: `${url}?access_token=synthetic-forbidden-query`, headers: ctx.headers })).statusCode).toBe(400);
    const preflight = await ctx.app.inject({ method: 'OPTIONS', url, headers: {
      origin: ctx.headers.origin, 'access-control-request-method': 'GET',
      'access-control-request-headers': 'Authorization',
    } });
    expect(preflight.statusCode).toBeLessThan(400);
    expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');
    ctx.setTime(new Date(ctx.expiresAt));
    expect((await ctx.app.inject({ url, headers: ctx.headers })).statusCode).toBe(401);
    expect(ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(0);
    expect(ctx.logLines.join('')).not.toContain('synthetic-forbidden-query');
  });

  it('receives exact update/delete payloads, excludes other boards, and releases listener on disconnect', async () => {
    const ctx = await fixture();
    const client = await connect(ctx);
    const other = await connect(ctx, ctx.otherBoardId);
    const dueDate = '2026-12-04T08:30:00.000Z';
    const result = await ctx.patch(dueDate);
    expect(result.statusCode).toBe(200);
    await expect.poll(() => events(client.text()).length).toBe(1);
    const [event] = events(client.text());
    expect(event).toEqual({
      eventId: expect.stringMatching(/^[0-9a-f-]{36}$/), boardId: ctx.boardId,
      cardId: ctx.cardId, dueDate, updatedAt: result.json().data.updatedAt,
    });
    expect(client.text()).toContain(`id: ${event.eventId}\nevent: card.dueDate.updated\n`);
    expect((await ctx.patch(null)).statusCode).toBe(200);
    await expect.poll(() => events(client.text()).length).toBe(2);
    expect(events(client.text())[1]).toMatchObject({ boardId: ctx.boardId, cardId: ctx.cardId, dueDate: null });
    expect(events(client.text())[1].eventId).not.toBe(event.eventId);
    expect(events(other.text())).toEqual([]);
    client.stop();
    await client.closed;
    await expect.poll(() => ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(0);
  });

  it.each(['membership', 'expiry', 'user', 'authorization failure'] as const)('closes before sending after %s changes', async change => {
    const ctx = await fixture();
    const client = await connect(ctx);
    if (change === 'membership') ctx.roles.delete(ctx.boardId);
    if (change === 'expiry') ctx.setTime(new Date(ctx.expiresAt));
    if (change === 'user') ctx.repo.users.delete(ctx.user.id);
    if (change === 'authorization failure') vi.mocked(ctx.roleReader.findRole).mockRejectedValue(new Error('Synthetic unavailable DB'));
    ctx.app.cardEvents.publish({
      boardId: ctx.boardId, cardId: ctx.cardId, dueDate: null, updatedAt: '2026-11-12T12:00:00.000Z',
    });
    await client.closed;
    expect(events(client.text())).toEqual([]);
    expect(ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(0);
  });

  it('closes active streams during server preClose without waiting forever', async () => {
    const ctx = await fixture();
    const client = await connect(ctx);
    await ctx.app.close();
    await client.closed;
    expect(ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(0);
  });

  it('does not open a new stream if shutdown starts while the initial grant is awaiting DB', async () => {
    const ctx = await fixture();
    let release!: () => void;
    let entered = false;
    vi.mocked(ctx.roleReader.findRole).mockImplementationOnce(async selector => {
      entered = true;
      await new Promise<void>(resolve => { release = resolve; });
      return { ...selector, role: 'Member' };
    });
    const pending = ctx.app.inject({ url: `/api/boards/${ctx.boardId}/events`, headers: ctx.headers }).then(result => result);
    try {
      await expect.poll(() => entered).toBe(true);
      const shutdown = ctx.app.close();
      // Let Fastify's preClose hooks run while the grant is still blocked.
      await new Promise<void>(resolve => { setImmediate(resolve); });
      release();
      expect((await pending).statusCode).toBe(503);
      await shutdown;
      expect(ctx.app.cardEvents.subscriberCount(ctx.boardId)).toBe(0);
    } finally { release?.(); }
  });
});

describe('bounded stream lifecycle and idle authorization', () => {
  const streams: ReturnType<typeof createBoardEventStream>[] = [];
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-12T00:00:00Z')); });
  afterEach(() => {
    streams.splice(0).forEach(stream => stream.close());
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
  function setup(consume = true) {
    const hub = createCardEventHub();
    const checkAccess = vi.fn(async () => {});
    const onClose = vi.fn();
    const connection = createBoardEventStream({
      hub, boardId: 'synthetic-board', expiresAt: Date.now() + HEARTBEAT_MS * 4,
      now: () => new Date(), checkAccess, onClose,
    });
    streams.push(connection);
    let text = '';
    if (consume) connection.stream.on('data', chunk => { text += chunk.toString(); });
    const publish = () => hub.publish({
      boardId: 'synthetic-board', cardId: 'synthetic-card', dueDate: null, updatedAt: '2026-11-12T00:00:00Z',
    });
    return { ...connection, hub, checkAccess, onClose, publish, text: () => text };
  }

  it('checks access on heartbeat and closes an idle stream after permission loss', async () => {
    const ctx = setup();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(ctx.text()).toContain(': heartbeat\n\n');
    expect(ctx.checkAccess).toHaveBeenCalledOnce();
    ctx.checkAccess.mockRejectedValueOnce(new Error('Synthetic revoked access'));
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
    expect(ctx.stream.destroyed).toBe(true);
  });

  it('expires without any card events, removes timers, and makes close idempotent', async () => {
    const ctx = setup();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 4);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    ctx.close();
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
  });

  it('does not send an event when permission is revoked during an in-flight access check', async () => {
    const ctx = setup();
    let reject!: (error: Error) => void;
    ctx.checkAccess.mockImplementationOnce(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    ctx.publish();
    reject(new Error('Synthetic permission loss'));
    await vi.advanceTimersByTimeAsync(0);
    expect(events(ctx.text())).toEqual([]);
    expect(ctx.onClose).toHaveBeenCalledOnce();
  });

  it('bounds pending events while the access repository is slow', async () => {
    const ctx = setup();
    let resolve!: () => void;
    ctx.checkAccess.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
    for (let i = 0; i < MAX_PENDING_EVENTS + 2; i++) ctx.publish();
    expect(ctx.stream.destroyed).toBe(true);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
    expect(ctx.checkAccess).toHaveBeenCalledOnce();
    resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(events(ctx.text())).toEqual([]);
  });

  it('expires and discards pending delivery even if the access check never resolves in time', async () => {
    const ctx = setup();
    let resolve!: () => void;
    ctx.checkAccess.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    ctx.publish();
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 4);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
    resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(events(ctx.text())).toEqual([]);
  });

  it('disconnects a non-reading client at the buffer limit', async () => {
    const ctx = setup(false);
    for (let i = 0; i < 500 && !ctx.stream.destroyed; i++) {
      ctx.publish();
      await vi.advanceTimersByTimeAsync(0);
    }
    expect(ctx.stream.destroyed).toBe(true);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.stream.readableLength).toBeLessThan(STREAM_BUFFER_BYTES + 1024);
    expect(ctx.stream.writableLength).toBeLessThan(STREAM_BUFFER_BYTES + 1024);
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
  });

  it('removes subscriptions and timers if the source stream is destroyed', async () => {
    const ctx = setup();
    ctx.stream.destroy();
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.onClose).toHaveBeenCalledOnce();
    expect(ctx.hub.subscriberCount('synthetic-board')).toBe(0);
  });
});
