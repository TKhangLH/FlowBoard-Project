import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Duplex } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRoleReader } from '../src/authorization/contracts.js';
import type { BoardOperationsRepository } from '../src/authorization/operations.js';
import type { CardRoutesOptions } from '../src/cards/card.routes.js';
import type { CommentRepository } from '../src/comments/comment.contracts.js';
import type { Passwords } from '../src/password.js';
import { createBoardRealtimeHub, createDbBoardResourceLookup, type BoardResourceLookup } from '../src/realtime/board-realtime.js';
import { createNotificationLifecycle } from '../src/notifications/lifecycle.js';
import type { createListService } from '../src/services/list.service.js';
import { MemoryRepository, config as testConfig, fixtureUser } from './helpers.js';

const BOARD_A = '11111111-1111-4111-8111-111111111111';
const BOARD_B = '22222222-2222-4222-8222-222222222222';
const LIST_1 = '33333333-3333-4333-8333-333333333333';
const LIST_2 = '44444444-4444-4444-8444-444444444444';
const CARD_1 = '55555555-5555-4555-8555-555555555555';
const COMMENT_1 = '66666666-6666-4666-8666-666666666666';
const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OUTSIDER = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const ALLOWED_ORIGIN = 'https://flowboard-staging.vercel.app';

function createFastPasswords(): Passwords {
  return {
    async hash(password) {
      return `hash:${password}`;
    },
    async verify(password, stored) {
      return stored === `hash:${password}`;
    },
  };
}

/** In-memory bidirectional Duplex pair so WebSocket tests never need loopback TCP ports. */
function createDuplexPair() {
  const clientChunks: Buffer[] = [];
  const serverChunks: Buffer[] = [];
  let clientSide!: Duplex;
  let serverSide!: Duplex;

  clientSide = new Duplex({
    read() {
      while (clientChunks.length > 0) {
        if (!this.push(clientChunks.shift()!)) break;
      }
    },
    write(chunk, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      serverChunks.push(buf);
      serverSide.read(0);
      if (serverChunks.length > 0) serverSide.push(serverChunks.shift()!);
      cb();
    },
    final(cb) {
      serverSide.push(null);
      cb();
    },
  });

  serverSide = new Duplex({
    read() {
      while (serverChunks.length > 0) {
        if (!this.push(serverChunks.shift()!)) break;
      }
    },
    write(chunk, _enc, cb) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      clientChunks.push(buf);
      clientSide.read(0);
      if (clientChunks.length > 0) clientSide.push(clientChunks.shift()!);
      cb();
    },
    final(cb) {
      clientSide.push(null);
      cb();
    },
  });

  // ws expects net.Socket-like helpers on the server socket.
  const socketLike = serverSide as Duplex & {
    setTimeout?: () => void;
    setNoDelay?: () => void;
    setKeepAlive?: () => void;
    remoteAddress?: string;
  };
  socketLike.setTimeout = () => {};
  socketLike.setNoDelay = () => {};
  socketLike.setKeepAlive = () => {};
  socketLike.remoteAddress = '127.0.0.1';
  serverSide.on('close', () => {
    if (!clientSide.destroyed) clientSide.destroy();
  });
  clientSide.on('close', () => {
    if (!serverSide.destroyed) serverSide.destroy();
  });

  return { clientSide, serverSide: socketLike };
}

function encodeClientFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4);
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(6);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else {
    header = Buffer.alloc(8);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, masked]);
}

interface ParsedServerFrame {
  opcode: number;
  payload: Buffer;
}

function decodeServerFrames(buf: Buffer): { frames: ParsedServerFrame[]; rest: Buffer } {
  const frames: ParsedServerFrame[] = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const opcode = buf[offset] & 0x0f;
    let payloadLen = buf[offset + 1] & 0x7f;
    let headerLen = 2;
    if (payloadLen === 126) {
      if (offset + 4 > buf.length) break;
      payloadLen = buf.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (offset + 10 > buf.length) break;
      payloadLen = Number(buf.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    if (offset + headerLen + payloadLen > buf.length) break;
    frames.push({ opcode, payload: buf.subarray(offset + headerLen, offset + headerLen + payloadLen) });
    offset += headerLen + payloadLen;
  }
  return { frames, rest: buf.subarray(offset) };
}

class InMemoryWsClient {
  httpResponse = '';
  statusCode = 0;
  messages: Record<string, unknown>[] = [];
  pingsReceived = 0;
  closeCode: number | null = null;
  closed = false;
  private rawBuf: Buffer = Buffer.alloc(0);
  private handshakeDone = false;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly clientSide: Duplex,
    private readonly autoPong = true,
  ) {
    clientSide.on('data', (chunk: Buffer) => {
      this.rawBuf = Buffer.concat([this.rawBuf, chunk]);
      if (!this.handshakeDone) {
        const sep = this.rawBuf.indexOf('\r\n\r\n');
        if (sep === -1) return;
        this.httpResponse = this.rawBuf.subarray(0, sep).toString('utf8');
        const statusMatch = this.httpResponse.match(/^HTTP\/1\.1\s+(\d{3})/);
        this.statusCode = statusMatch ? Number(statusMatch[1]) : 0;
        this.rawBuf = this.rawBuf.subarray(sep + 4);
        this.handshakeDone = true;
        if (this.statusCode !== 101) {
          this.closed = true;
          this.notify();
          return;
        }
      }
      if (this.statusCode === 101) {
        const { frames, rest } = decodeServerFrames(this.rawBuf);
        this.rawBuf = rest;
        for (const frame of frames) {
          if (frame.opcode === 0x1) {
            this.messages.push(JSON.parse(frame.payload.toString('utf8')));
          } else if (frame.opcode === 0x9) {
            this.pingsReceived += 1;
            if (this.autoPong) {
              this.clientSide.write(encodeClientFrame(0xA, frame.payload));
            }
          } else if (frame.opcode === 0x8) {
            this.closeCode = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1005;
            this.closed = true;
          }
        }
        this.notify();
      }
    });
    clientSide.on('end', () => {
      this.closed = true;
      this.notify();
    });
    clientSide.on('close', () => {
      this.closed = true;
      this.notify();
    });
  }

  sendJson(data: unknown) {
    this.clientSide.write(encodeClientFrame(0x1, Buffer.from(JSON.stringify(data), 'utf8')));
  }

  close() {
    this.clientSide.write(encodeClientFrame(0x8, Buffer.from([0x03, 0xe8])));
    this.clientSide.end();
  }

  waitFor(predicate: () => boolean, timeoutMs = 1500): Promise<void> {
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for WS condition')), timeoutMs);
      const check = () => {
        if (predicate()) {
          clearTimeout(timer);
          resolve();
        }
      };
      this.waiters.push(check);
    });
  }

  private notify() {
    for (const fn of this.waiters) fn();
  }
}

function connectWs(
  app: Awaited<ReturnType<typeof buildApp>>,
  url: string,
  options?: { origin?: string | null; authorization?: string; autoPong?: boolean },
) {
  const { clientSide, serverSide } = createDuplexPair();
  const client = new InMemoryWsClient(clientSide, options?.autoPong ?? true);
  const headers: Record<string, string> = {
    host: 'api.flowboard.test',
    upgrade: 'websocket',
    connection: 'Upgrade',
    'sec-websocket-key': randomBytes(16).toString('base64'),
    'sec-websocket-version': '13',
  };
  if (options?.origin !== null) {
    headers.origin = options?.origin ?? ALLOWED_ORIGIN;
  }
  if (options?.authorization) {
    headers.authorization = options.authorization;
  }
  const req = { url, method: 'GET', headers } as unknown as IncomingMessage;
  app.server.emit('upgrade', req, serverSide, Buffer.alloc(0));
  return client;
}

async function setupRealtimeApp(options?: { pingIntervalMs?: number; requireOrigin?: boolean }) {
  const passwords = createFastPasswords();
  const userA = { ...fixtureUser(await passwords.hash('PassA@123')), id: USER_A, email: 'a@example.com', fullName: 'User A' };
  const userB = { ...fixtureUser(await passwords.hash('PassB@123')), id: USER_B, email: 'b@example.com', fullName: 'User B' };
  const outsider = { ...fixtureUser(await passwords.hash('PassC@123')), id: OUTSIDER, email: 'c@example.com', fullName: 'Outsider' };
  const authRepo = new MemoryRepository();
  authRepo.users.set(userA.id, userA);
  authRepo.users.set(userB.id, userB);
  authRepo.users.set(outsider.id, outsider);

  const memberships = new Map<string, 'Admin' | 'Member' | 'Observer'>([
    [`${BOARD_A}:${USER_A}`, 'Admin'],
    [`${BOARD_A}:${USER_B}`, 'Member'],
    [`${BOARD_B}:${OUTSIDER}`, 'Admin'],
  ]);

  const boardRoleReader: BoardRoleReader = {
    async findRole({ userId, boardId }) {
      const role = memberships.get(`${boardId}:${userId}`);
      return role ? { userId, boardId, role } : null;
    },
  };

  const boardResourceLookup: BoardResourceLookup = {
    async findMemberBoardIds(userId) {
      return userId === USER_A ? [BOARD_A] : [];
    },
    async findBoardIdByCardId(cardId) {
      return cardId === CARD_1 ? BOARD_A : null;
    },
    async findBoardIdByCommentId(commentId) {
      return commentId === COMMENT_1 ? { boardId: BOARD_A, cardId: CARD_1 } : null;
    },
  };

  const nowDate = new Date('2026-11-23T12:00:00.000Z');
  const cardService: CardRoutesOptions['service'] = {
    async create(_actor, input) {
      const data = input as { listId: string; title: string; dueDate?: string };
      return {
        id: CARD_1,
        listId: data.listId,
        title: data.title,
        position: 'a0',
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
    async updateTitle(_actor, input) {
      const data = input as { id: string; title: string };
      return {
        id: data.id,
        listId: LIST_1,
        title: data.title,
        position: 'a0',
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
    async updateDescription(_actor, input) {
      const data = input as { id: string; description: string | null };
      return {
        id: data.id,
        listId: LIST_1,
        title: 'Thiết kế UI đăng nhập',
        description: data.description,
        position: 'a0',
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
    async move(_actor, input) {
      const data = input as { id: string; targetListId?: string; listId?: string };
      return {
        id: data.id,
        listId: data.targetListId ?? data.listId ?? LIST_2,
        title: 'Thiết kế UI đăng nhập',
        position: 'a0V',
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
    async updateDueDate(_actor, cardId, dueDate) {
      return {
        id: String(cardId),
        listId: LIST_1,
        title: 'Thiết kế UI đăng nhập',
        position: 'a0',
        dueDate: typeof dueDate === 'string' ? new Date(dueDate) : null,
        isOverdue: false,
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
    async deleteArchived() {
      throw new Error('Card deletion is not configured in this WebSocket fixture');
    },
    async setArchived(_actor, cardId, isArchived) {
      return {
        id: String(cardId),
        listId: LIST_1,
        title: 'Thiết kế UI đăng nhập',
        position: 'a0',
        isArchived: Boolean(isArchived),
        createdAt: nowDate,
        updatedAt: nowDate,
      };
    },
  };

  const listService: ReturnType<typeof createListService> = {
    async create(_actor, input) {
      const data = input as { boardId: string; title: string };
      return { id: LIST_1, boardId: data.boardId, title: data.title, position: 1000, createdAt: nowDate, updatedAt: nowDate };
    },
    async update(_actor, input) {
      const data = input as { boardId: string; listId: string; title: string };
      return { id: data.listId, boardId: data.boardId, title: data.title, position: 1000, createdAt: nowDate, updatedAt: nowDate };
    },
    async updateTitleById(_actor, listId, title) {
      return { id: String(listId), boardId: BOARD_A, title: String(title), position: 1000, createdAt: nowDate, updatedAt: nowDate };
    },
    async delete() {},
    async setArchived(_actor, listId, isArchived) {
      return { id: String(listId), boardId: BOARD_A, title: 'Cần làm', position: 1000, isArchived, createdAt: nowDate, updatedAt: nowDate };
    },
  };

  const commentRepo: CommentRepository = {
    async getCardComments() {
      return [];
    },
    async createComment(cardId, content, callerId) {
      return {
        id: COMMENT_1,
        cardId,
        content,
        isEdited: false,
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
        author: { id: callerId, fullName: 'User A', email: 'a@example.com', avatarUrl: null, initials: 'UA' },
      };
    },
    async updateComment(commentId, content, callerId) {
      return {
        id: commentId,
        cardId: CARD_1,
        content,
        isEdited: true,
        newMentionUserIds: [],
        createdAt: nowDate.toISOString(),
        updatedAt: nowDate.toISOString(),
        author: { id: callerId, fullName: 'User A', email: 'a@example.com', avatarUrl: null, initials: 'UA' },
      };
    },
    async deleteComment() {},
  };

  const boardOperationsRepo: BoardOperationsRepository = {
    async transaction(boardId, work) {
      return work({
        roles: boardRoleReader,
        resources: {
          findList: async id => ({ id, boardId }),
          findCard: async id => ({ id, listId: LIST_1 }),
        },
        findBoard: async id => (id === BOARD_A || id === BOARD_B ? { id, name: 'Dự án FlowBoard' } : null),
        execute: async (targetBoardId, _target, operation) => {
          if (operation.type === 'changeRole') {
            memberships.set(`${targetBoardId}:${operation.data.userId}`, operation.data.role);
            return { userId: operation.data.userId, role: operation.data.role };
          }
          if (operation.type === 'removeMember') {
            memberships.delete(`${targetBoardId}:${operation.data.userId}`);
            return { userId: operation.data.userId };
          }
          return {};
        },
      });
    },
  };

  const cfg = { ...testConfig(), origins: ['http://localhost:5173', ALLOWED_ORIGIN] };
  const boardRealtime = createBoardRealtimeHub(undefined, boardResourceLookup);
  const app = await buildApp({
    config: cfg,
    repo: authRepo,
    passwords,
    boardRoleReader,
    boardResourceLookup,
    boardRealtime,
    cardService,
    listService,
    commentRepo,
    boardOperationsRepo,
    wsPingIntervalMs: options?.pingIntervalMs ?? 60_000,
    wsRequireOrigin: options?.requireOrigin ?? true,
  });

  const loginAs = async (email: string, password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: ALLOWED_ORIGIN, 'content-type': 'application/json' },
      payload: { email, password },
    });
    return res.json().data.accessToken as string;
  };

  const tokenA = await loginAs('a@example.com', 'PassA@123');
  const tokenB = await loginAs('b@example.com', 'PassB@123');
  const tokenOutsider = await loginAs('c@example.com', 'PassC@123');

  return { app, tokenA, tokenB, tokenOutsider, memberships, boardRealtime };
}

describe('PBI-031 WebSocket Realtime Gateway', () => {
  it('signals avatar changes only to other tabs in a shared board room', async () => {
    const { app, tokenA, tokenB, tokenOutsider } = await setupRealtimeApp();
    const sender = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenA}&clientId=avatar-origin`);
    const receiver = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenB}&clientId=avatar-peer`);
    const outsider = connectWs(app, `/ws/boards/${BOARD_B}?token=${tokenOutsider}`);
    await Promise.all([sender, receiver, outsider].map(ws =>
      ws.waitFor(() => ws.messages.some(message => message.type === 'connected'))));

    const headers = { authorization: `Bearer ${tokenA}`, 'x-client-id': 'avatar-origin' };
    const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
    const upload = await app.inject({ method: 'POST', url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': 'image/jpeg' }, payload });
    expect(upload.statusCode).toBe(200);
    const avatarEvents = (ws: typeof receiver) => ws.messages.filter(message => message.type === 'member:avatar_changed');
    await receiver.waitFor(() => avatarEvents(receiver).length === 1);

    const remove = await app.inject({ method: 'DELETE', url: '/api/users/me/avatar', headers });
    expect(remove.statusCode).toBe(200);
    await receiver.waitFor(() => avatarEvents(receiver).length === 2);
    expect(avatarEvents(receiver).map(event => event.payload)).toEqual([{ userId: USER_A }, { userId: USER_A }]);
    expect(avatarEvents(sender)).toEqual([]);
    expect(avatarEvents(outsider)).toEqual([]);
  });

  it('enforces Origin (Vercel domain), JWT token verification, and Board membership on handshake & join', async () => {
    const { app, tokenA, tokenOutsider } = await setupRealtimeApp();

    // 1. Disallowed origin -> 403
    const badOrigin = connectWs(app, `/ws?token=${tokenA}`, { origin: 'https://evil.example.com' });
    await badOrigin.waitFor(() => badOrigin.closed);
    expect(badOrigin.statusCode).toBe(403);

    // 2. Missing origin when requireOrigin=true -> 403
    const missingOrigin = connectWs(app, `/ws?token=${tokenA}`, { origin: null });
    await missingOrigin.waitFor(() => missingOrigin.closed);
    expect(missingOrigin.statusCode).toBe(403);

    // 3. Missing or invalid token -> 401
    const noToken = connectWs(app, '/ws');
    await noToken.waitFor(() => noToken.closed);
    expect(noToken.statusCode).toBe(401);

    const badToken = connectWs(app, '/ws?token=not-a-valid-jwt');
    await badToken.waitFor(() => badToken.closed);
    expect(badToken.statusCode).toBe(401);

    // 4. Outsider cannot open /ws/boards/:boardId directly -> 403
    const forbiddenBoard = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenOutsider}`);
    await forbiddenBoard.waitFor(() => forbiddenBoard.closed);
    expect(forbiddenBoard.statusCode).toBe(403);

    // 5. Outsider connected to /ws cannot join BOARD_A -> error FORBIDDEN
    const outsiderWs = connectWs(app, `/ws?token=${tokenOutsider}`);
    await outsiderWs.waitFor(() => outsiderWs.messages.length >= 1);
    expect(outsiderWs.messages[0].type).toBe('connected');
    outsiderWs.sendJson({ type: 'join_board', boardId: BOARD_A });
    await outsiderWs.waitFor(() => outsiderWs.messages.length >= 2);
    expect(outsiderWs.messages[1]).toMatchObject({ type: 'error', code: 'FORBIDDEN', boardId: BOARD_A });

    outsiderWs.close();
    await app.close();
  });

  it('broadcasts card create/update/move/archive, list, and comment events to board room, skips originating tab, and syncs second tab of same user', async () => {
    const { app, tokenA, tokenB, tokenOutsider } = await setupRealtimeApp();

    // User A opens two browsers/tabs (tab-a1 and tab-a2), User B opens board A, Outsider opens board B.
    const tabA1 = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenA}&clientId=tab-a1`);
    const tabA2 = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenA}&clientId=tab-a2`);
    const wsB = connectWs(app, `/ws?token=${tokenB}&clientId=tab-b1`);
    const wsOtherBoard = connectWs(app, `/ws/boards/${BOARD_B}?token=${tokenOutsider}&clientId=tab-c1`);

    await Promise.all([
      tabA1.waitFor(() => tabA1.messages.length >= 1),
      tabA2.waitFor(() => tabA2.messages.length >= 1),
      wsB.waitFor(() => wsB.messages.length >= 1),
      wsOtherBoard.waitFor(() => wsOtherBoard.messages.length >= 1),
    ]);

    wsB.sendJson({ type: 'join_board', boardId: BOARD_A });
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'joined_board'));

    // 1. User A (tab-a1) creates card -> tab-a2 & User B receive card:created; tab-a1 & Board B do NOT.
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/boards/${BOARD_A}/lists/${LIST_1}/cards`,
      headers: { authorization: `Bearer ${tokenA}`, 'x-client-id': 'tab-a1' },
      payload: { title: 'Kiểm tra tính năng đăng nhập', dueDate: '2027-02-01T03:00:00.000Z' },
    });
    expect(createRes.statusCode).toBe(201);

    await Promise.all([
      tabA2.waitFor(() => tabA2.messages.some(m => m.type === 'card:created')),
      wsB.waitFor(() => wsB.messages.some(m => m.type === 'card:created')),
    ]);
    expect(createRes.json().data.dueDate).toBe('2027-02-01T03:00:00.000Z');
    expect(wsB.messages.find(m => m.type === 'card:created')).toMatchObject({
      payload: { card: { dueDate: '2027-02-01T03:00:00.000Z' } },
    });
    expect(tabA1.messages.some(m => m.type === 'card:created')).toBe(false);
    expect(wsOtherBoard.messages.some(m => m.type === 'card:created')).toBe(false);

    // 2. User A (tab-a1) renames card -> User B & tab-a2 receive card:updated.
    const renameRes = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${CARD_1}`,
      headers: { authorization: `Bearer ${tokenA}`, 'x-client-id': 'tab-a1' },
      payload: { title: 'Thiết kế UI đăng nhập' },
    });
    expect(renameRes.statusCode).toBe(200);
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'card:updated'));

    // 3. User A (tab-a1) moves card -> tab-a2 & User B receive card:moved with Fractional Indexing position.
    const moveRes = await app.inject({
      method: 'PATCH',
      url: `/api/cards/${CARD_1}/move`,
      headers: { authorization: `Bearer ${tokenA}`, 'x-client-id': 'tab-a1' },
      payload: { targetListId: LIST_2 },
    });
    expect(moveRes.statusCode).toBe(200);
    await Promise.all([
      tabA2.waitFor(() => tabA2.messages.some(m => m.type === 'card:moved')),
      wsB.waitFor(() => wsB.messages.some(m => m.type === 'card:moved')),
    ]);
    const movedMsg = wsB.messages.find(m => m.type === 'card:moved')!;
    expect((movedMsg.payload as { card: { listId: string; position: string } }).card.listId).toBe(LIST_2);
    expect((movedMsg.payload as { card: { position: string } }).card.position).toBeTruthy();

    // 4. User A (tab-a1) adds comment -> User B receives comment:created.
    const commentRes = await app.inject({
      method: 'POST',
      url: `/api/cards/${CARD_1}/comments`,
      headers: { authorization: `Bearer ${tokenA}`, 'x-client-id': 'tab-a1' },
      payload: { content: 'Hoàn thành phần header rồi nhé!' },
    });
    expect(commentRes.statusCode).toBe(201);
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'comment:created'));

    // 5. User A (tab-a1) creates a list -> User B receives list:created.
    const listRes = await app.inject({
      method: 'POST',
      url: `/api/boards/${BOARD_A}/lists`,
      headers: { authorization: `Bearer ${tokenA}`, 'x-client-id': 'tab-a1' },
      payload: { title: 'Đang thực hiện' },
    });
    expect(listRes.statusCode).toBe(201);
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'list:created'));

    // Tab A1 should NEVER have received any of its own events back.
    expect(tabA1.messages).toHaveLength(1); // only 'connected'

    tabA1.close();
    tabA2.close();
    wsB.close();
    wsOtherBoard.close();
    await app.close();
  });

  it('delivers notification invalidation to both tabs of the recipient only', async () => {
    const { app, tokenA, tokenB, boardRealtime } = await setupRealtimeApp();
    const tabB1 = connectWs(app, `/ws?token=${tokenB}&clientId=tab-b1`);
    const tabB2 = connectWs(app, `/ws?token=${tokenB}&clientId=tab-b2`);
    const tabA = connectWs(app, `/ws?token=${tokenA}&clientId=tab-a`);
    const tabs = [tabB1, tabB2, tabA];
    try {
      await Promise.all(tabs.map(tab => tab.waitFor(() => tab.messages.length >= 1)));
      const lifecycle = createNotificationLifecycle(boardRealtime);
      lifecycle.publish([{ id: 'notification-id', user_id: USER_B, revision: 1 }]);

      for (const tab of [tabB1, tabB2]) {
        await tab.waitFor(() => tab.messages.some(message => message.type === 'notification:changed'));
        expect(tab.messages).toContainEqual({ type: 'notification:changed', items: [{ id: 'notification-id', revision: 1 }] });
      }
      expect(tabA.messages.some(message => message.type === 'notification:changed')).toBe(false);
    } finally {
      for (const tab of tabs) tab.close();
      await app.close();
    }
  });

  it('notifies role changes and evicts removed members from board rooms', async () => {
    const { app, tokenA, tokenB } = await setupRealtimeApp();

    const wsB = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenB}&clientId=tab-b1`);
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'connected'));

    // 1. Admin changes User B role -> User B receives member:role_updated.
    const roleRes = await app.inject({
      method: 'PATCH',
      url: `/api/boards/${BOARD_A}/members/${USER_B}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { role: 'Observer' },
    });
    expect(roleRes.statusCode).toBe(200);
    await wsB.waitFor(() => wsB.messages.some(m => m.type === 'member:role_updated'));
    expect(wsB.messages.find(m => m.type === 'member:role_updated')?.payload).toEqual({
      userId: USER_B,
      role: 'Observer',
    });

    // 2. Admin removes User B -> User B receives member:removed and direct board socket closes with 4403.
    const removeRes = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${BOARD_A}/members/${USER_B}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(removeRes.statusCode).toBe(200);
    await wsB.waitFor(() => wsB.closed && wsB.closeCode === 4403);
    expect(wsB.messages.some(m => m.type === 'member:removed')).toBe(true);

    await app.close();
  });

  it('sends periodic heartbeat pings, handles JSON ping/pong, and terminates unresponsive sockets', async () => {
    const { app, tokenA, tokenB } = await setupRealtimeApp({ pingIntervalMs: 40 });

    const aliveClient = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenA}`, { autoPong: true });
    const deadClient = connectWs(app, `/ws/boards/${BOARD_A}?token=${tokenB}`, { autoPong: false });

    await Promise.all([
      aliveClient.waitFor(() => aliveClient.messages.some(m => m.type === 'connected')),
      deadClient.waitFor(() => deadClient.messages.some(m => m.type === 'connected')),
    ]);

    // App-level JSON ping/pong
    aliveClient.sendJson({ type: 'ping' });
    await aliveClient.waitFor(() => aliveClient.messages.some(m => m.type === 'pong'));

    // Wait for periodic protocol ping & dead client termination
    await aliveClient.waitFor(() => aliveClient.pingsReceived >= 2);
    await deadClient.waitFor(() => deadClient.closed);
    expect(aliveClient.closed).toBe(false);

    aliveClient.close();
    await app.close();
  });

  it('looks up boardId for cards and comments via Postgres helper', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ board_id: BOARD_A }] })
      .mockResolvedValueOnce({ rows: [{ board_id: BOARD_A, card_id: CARD_1 }] });
    const lookup = createDbBoardResourceLookup({ query } as never);

    expect(await lookup.findBoardIdByCardId(CARD_1)).toBe(BOARD_A);
    expect(await lookup.findBoardIdByCommentId(COMMENT_1)).toEqual({ boardId: BOARD_A, cardId: CARD_1 });
  });
});
