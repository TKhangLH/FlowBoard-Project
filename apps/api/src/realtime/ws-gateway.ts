import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { BoardRoleReader } from '../authorization/contracts.js';
import { canBoardAction } from '../authorization/policy.js';
import type { BoardRealtimeEvent, BoardRealtimeHub } from './board-realtime.js';

export const WS_CLOSE_CODES = {
  GOING_AWAY: 1001,
  UNAUTHORIZED: 4401,
  FORBIDDEN: 4403,
} as const;

const uuidSchema = z.string().uuid().transform(v => v.toLowerCase());

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join_board'), boardId: uuidSchema }).strict(),
  z.object({ type: z.literal('leave_board'), boardId: uuidSchema }).strict(),
  z.object({ type: z.literal('ping') }).strict(),
]);

export interface VerifiedWsSession {
  sub: string;
  exp: number;
}

export interface WebSocketGatewayOptions {
  hub: BoardRealtimeHub;
  roles: BoardRoleReader;
  origins: readonly string[];
  verifyAccessToken: (rawToken: string) => Promise<VerifiedWsSession | null>;
  now?: () => Date;
  pingIntervalMs?: number;
  requireOrigin?: boolean;
}

interface TrackedClient {
  ws: WebSocket;
  userId: string;
  clientId?: string;
  expiresAtMs: number;
  directBoardId?: string;
  rooms: Set<string>;
  isAlive: boolean;
}

function rejectUpgrade(socket: Duplex, statusCode: 400 | 401 | 403 | 404 | 503, message: string) {
  const statusText: Record<typeof statusCode, string> = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    503: 'Service Unavailable',
  };
  const body = JSON.stringify({ error: { message } });
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText[statusCode]}\r\n`
    + 'Content-Type: application/json; charset=utf-8\r\n'
    + `Content-Length: ${Buffer.byteLength(body)}\r\n`
    + 'Connection: close\r\n\r\n'
    + body,
  );
  socket.destroy();
}

function extractToken(request: IncomingMessage, url: URL): string | null {
  const fromQuery = url.searchParams.get('token')?.trim();
  if (fromQuery) return fromQuery;

  const authHeader = request.headers.authorization;
  const fromBearer = typeof authHeader === 'string'
    ? authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim()
    : undefined;
  if (fromBearer) return fromBearer;

  return null;
}

function extractWsClientId(request: IncomingMessage, url: URL): string | undefined {
  const fromQuery = url.searchParams.get('clientId')?.trim();
  if (fromQuery && fromQuery.length <= 128) return fromQuery;
  const fromHeader = request.headers['x-client-id'];
  if (typeof fromHeader === 'string' && fromHeader.trim() && fromHeader.trim().length <= 128) {
    return fromHeader.trim();
  }
  return undefined;
}

function isOriginAllowed(
  originHeader: string | string[] | undefined,
  allowedOrigins: ReadonlySet<string>,
  requireOrigin: boolean,
): boolean {
  if (originHeader === undefined) return !requireOrigin;
  if (Array.isArray(originHeader)) return false;
  const trimmed = originHeader.trim();
  if (!trimmed) return false;
  return allowedOrigins.has(trimmed);
}

function parseWsRoute(pathname: string): { kind: 'general' } | { kind: 'board'; boardId: string } | { kind: 'invalid_board' } | null {
  if (pathname === '/ws' || pathname === '/api/ws') return { kind: 'general' };
  const match = pathname.match(/^\/(?:api\/)?ws\/boards\/([^/]+)$/);
  if (!match) return null;
  const parsed = uuidSchema.safeParse(match[1]);
  if (!parsed.success) return { kind: 'invalid_board' };
  return { kind: 'board', boardId: parsed.data };
}

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Broken sockets are cleaned up on close/error/heartbeat.
  }
}

export function attachWebSocketGateway(app: FastifyInstance, options: WebSocketGatewayOptions) {
  const now = options.now ?? (() => new Date());
  const pingIntervalMs = options.pingIntervalMs ?? 25_000;
  const requireOrigin = options.requireOrigin ?? (process.env.NODE_ENV === 'production');
  const allowedOrigins = new Set(options.origins.map(o => o.trim()).filter(Boolean));

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const clients = new Set<TrackedClient>();
  const rooms = new Map<string, Set<TrackedClient>>();
  let closing = false;

  async function hasBoardReadAccess(userId: string, boardId: string): Promise<boolean> {
    try {
      const membership = await options.roles.findRole({ userId, boardId });
      return Boolean(
        membership
        && membership.userId === userId
        && membership.boardId === boardId
        && canBoardAction(membership.role, 'board.read'),
      );
    } catch {
      return false;
    }
  }

  function joinRoom(client: TrackedClient, boardId: string) {
    const set = rooms.get(boardId) ?? new Set<TrackedClient>();
    rooms.set(boardId, set);
    set.add(client);
    client.rooms.add(boardId);
  }

  function leaveRoom(client: TrackedClient, boardId: string) {
    const set = rooms.get(boardId);
    if (set) {
      set.delete(client);
      if (set.size === 0) rooms.delete(boardId);
    }
    client.rooms.delete(boardId);
  }

  function cleanupClient(client: TrackedClient) {
    for (const boardId of Array.from(client.rooms)) {
      leaveRoom(client, boardId);
    }
    clients.delete(client);
  }

  const unsubscribeEvents = options.hub.subscribeAll((event: BoardRealtimeEvent) => {
    const roomClients = rooms.get(event.boardId);
    if (!roomClients || roomClients.size === 0) return;

    for (const client of Array.from(roomClients)) {
      // Skip the exact originating tab so the actor isn't double-updated,
      // while still syncing other tabs/browsers of the same user.
      if (event.clientId && client.clientId && client.clientId === event.clientId) {
        continue;
      }
      safeSend(client.ws, event);
    }
  });

  const unsubscribeEvict = options.hub.onEvict(eviction => {
    const roomClients = rooms.get(eviction.boardId);
    if (!roomClients || roomClients.size === 0) return;

    for (const client of Array.from(roomClients)) {
      if (client.userId !== eviction.userId) continue;
      safeSend(client.ws, {
        type: 'member:removed',
        boardId: eviction.boardId,
        actorUserId: eviction.actorUserId,
        timestamp: now().toISOString(),
        payload: { userId: eviction.userId, reason: eviction.reason },
      });
      leaveRoom(client, eviction.boardId);
      if (client.directBoardId === eviction.boardId) {
        try {
          client.ws.close(WS_CLOSE_CODES.FORBIDDEN, 'Access revoked');
        } catch {
          client.ws.terminate();
        }
      }
    }
  });

  const unsubscribeUserEvents = options.hub.onUserEvent(({ userId, payload }) => {
    for (const client of Array.from(clients)) {
      if (client.userId !== userId) continue;
      safeSend(client.ws, payload);
    }
  });

  const unsubscribeCatalog = options.hub.onCatalogChanged(() => {
    for (const client of clients) safeSend(client.ws, { type: 'catalog:changed' });
  });

  const unsubscribeResync = options.hub.onResync(() => {
    for (const client of [...clients]) client.ws.close(1012, 'Realtime reconnect');
  });

  const heartbeat = setInterval(() => {
    const currentMs = now().getTime();
    for (const client of Array.from(clients)) {
      if (client.expiresAtMs <= currentMs) {
        try {
          client.ws.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Token expired');
        } catch {
          client.ws.terminate();
        }
        cleanupClient(client);
        continue;
      }
      if (!client.isAlive) {
        client.ws.terminate();
        cleanupClient(client);
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        client.ws.terminate();
        cleanupClient(client);
      }
    }
  }, pingIntervalMs);
  heartbeat.unref();

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      let url: URL;
      try {
        url = new URL(request.url ?? '/', 'http://localhost');
      } catch {
        rejectUpgrade(socket, 400, 'Yêu cầu WebSocket không hợp lệ.');
        return;
      }

      const route = parseWsRoute(url.pathname);
      if (!route) return;
      if (closing) {
        rejectUpgrade(socket, 503, 'Dịch vụ đang đóng.');
        return;
      }
      if (route.kind === 'invalid_board') {
        rejectUpgrade(socket, 400, 'Mã bảng không hợp lệ.');
        return;
      }

      if (!isOriginAllowed(request.headers.origin, allowedOrigins, requireOrigin)) {
        rejectUpgrade(socket, 403, 'Origin không được phép kết nối WebSocket.');
        return;
      }

      const rawToken = extractToken(request, url);
      if (!rawToken) {
        rejectUpgrade(socket, 401, 'Thiếu token xác thực WebSocket.');
        return;
      }

      const session = await options.verifyAccessToken(rawToken).catch(() => null);
      if (!session) {
        rejectUpgrade(socket, 401, 'Token xác thực không hợp lệ hoặc đã hết hạn.');
        return;
      }

      if (route.kind === 'board') {
        const allowed = await hasBoardReadAccess(session.sub, route.boardId);
        if (!allowed) {
          rejectUpgrade(socket, 403, 'Bạn không có quyền truy cập Board này.');
          return;
        }
      }

      if (socket.destroyed || closing) return;

      const clientId = extractWsClientId(request, url);

      wss.handleUpgrade(request, socket, head, ws => {
        const client: TrackedClient = {
          ws,
          userId: session.sub,
          clientId,
          expiresAtMs: session.exp * 1000,
          directBoardId: route.kind === 'board' ? route.boardId : undefined,
          rooms: new Set<string>(),
          isAlive: true,
        };
        clients.add(client);

        ws.on('pong', () => {
          client.isAlive = true;
        });

        ws.on('close', () => {
          cleanupClient(client);
        });

        ws.on('error', () => {
          cleanupClient(client);
        });

        ws.on('message', raw => {
          void (async () => {
            if (client.expiresAtMs <= now().getTime()) {
              ws.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Token expired');
              cleanupClient(client);
              return;
            }
            let parsedJson: unknown;
            try {
              parsedJson = JSON.parse(raw.toString('utf8'));
            } catch {
              safeSend(ws, { type: 'error', code: 'INVALID_JSON', message: 'Tin nhắn WebSocket không phải JSON hợp lệ.' });
              return;
            }

            const msg = clientMessageSchema.safeParse(parsedJson);
            if (!msg.success) {
              safeSend(ws, { type: 'error', code: 'INVALID_MESSAGE', message: 'Loại tin nhắn WebSocket không hợp lệ.' });
              return;
            }

            if (msg.data.type === 'ping') {
              client.isAlive = true;
              safeSend(ws, { type: 'pong', timestamp: now().toISOString() });
              return;
            }

            if (msg.data.type === 'leave_board') {
              leaveRoom(client, msg.data.boardId);
              safeSend(ws, { type: 'left_board', boardId: msg.data.boardId });
              return;
            }

            const allowed = await hasBoardReadAccess(client.userId, msg.data.boardId);
            if (!allowed) {
              safeSend(ws, {
                type: 'error',
                code: 'FORBIDDEN',
                boardId: msg.data.boardId,
                message: 'Bạn không phải thành viên của Board này.',
              });
              return;
            }

            joinRoom(client, msg.data.boardId);
            safeSend(ws, { type: 'joined_board', boardId: msg.data.boardId });
          })();
        });

        if (route.kind === 'board') {
          joinRoom(client, route.boardId);
        }

        safeSend(ws, {
          type: 'connected',
          userId: client.userId,
          ...(client.clientId ? { clientId: client.clientId } : {}),
          ...(route.kind === 'board' ? { boardId: route.boardId } : {}),
          timestamp: now().toISOString(),
        });
      });
    })();
  };

  app.server.on('upgrade', onUpgrade);

  app.addHook('preClose', async () => {
    closing = true;
    clearInterval(heartbeat);
    unsubscribeEvents();
    unsubscribeEvict();
    unsubscribeUserEvents();
    unsubscribeResync();
    unsubscribeCatalog();
    app.server.off('upgrade', onUpgrade);
    for (const client of Array.from(clients)) {
      if (client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.close(WS_CLOSE_CODES.GOING_AWAY, 'Server shutting down');
        } catch {
          // Ignore close errors during shutdown
        }
      }
      client.ws.terminate();
      cleanupClient(client);
    }
    for (const ws of wss.clients) {
      ws.terminate();
    }
    await new Promise<void>(resolve => {
      wss.close(() => resolve());
    });
  });

  return {
    roomSize(boardId: string): number {
      return rooms.get(boardId.trim().toLowerCase())?.size ?? 0;
    },
    connectionCount(): number {
      return clients.size;
    },
  };
}
