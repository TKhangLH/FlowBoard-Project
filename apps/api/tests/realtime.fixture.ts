import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole, BoardRoleReader } from '../src/authorization/contracts.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import type { CardRepository, CardTransaction } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

export async function realtimeFixture() {
  const settings = config();
  let time = new Date('2026-11-12T12:00:00.000Z');
  const now = () => time;
  const repo = new MemoryRepository();
  const user = fixtureUser(null);
  repo.users.set(user.id, user);
  const session = await createTokens(settings, now).issue(user.id);
  const boardId = randomUUID();
  const otherBoardId = randomUUID();
  const cardId = randomUUID();
  const listId = randomUUID();
  const roles = new Map<string, BoardRole>([[boardId, 'Member'], [otherBoardId, 'Observer']]);
  const roleReader: BoardRoleReader = {
    findRole: vi.fn(async selector => {
      const role = roles.get(selector.boardId);
      return selector.userId === user.id && role ? { ...selector, role } : null;
    }),
  };
  let saved: CardRecord<string> = {
    id: cardId, listId, title: 'Synthetic card', position: 'a0', dueDate: null,
    createdAt: now(), updatedAt: now(),
  };
  let staged = saved;
  const tx: CardTransaction<string> = {
    roles: roleReader,
    resources: {
      findCard: async id => id === cardId ? { id, listId } : null,
      findList: async id => id === listId ? { id, boardId } : null,
    },
    lockBoard: async id => id === boardId,
    getCardStats: async () => ({ count: 1, lastKey: 'a0' }),
    insertCard: async () => saved,
    updateDueDate: vi.fn(async (_id, dueDate) => {
      staged = { ...saved, dueDate, updatedAt: now() };
      return staged;
    }),
  };
  const commit = vi.fn(async () => {});
  const cardRepo: CardRepository<string> = {
    async transaction(work) {
      const result = await work(tx);
      await commit();
      saved = staged;
      return result;
    },
  };
  const logLines: string[] = [];
  const app = await buildApp({
    config: settings, repo, cardRepo, boardRoleReader: roleReader, now,
    passwords: { hash: async () => 'unused', verify: async () => false },
    logger: true, logStream: { write: line => { logLines.push(line); } },
  });
  await app.ready();
  const headers = { authorization: `Bearer ${session.accessToken}`, origin: 'http://localhost:5173' };
  const patch = (dueDate: unknown, extra = {}) => app.inject({
    method: 'PATCH', url: `/api/cards/${cardId}/due-date`, headers,
    payload: { dueDate, ...extra },
  });
  return {
    app, boardId, otherBoardId, cardId, user, repo, headers, roles, roleReader, tx, commit,
    patch, logLines, saved: () => saved, setTime: (date: Date) => { time = date; },
    expiresAt: now().getTime() + settings.accessTtl * 1000,
  };
}
