import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import { registerMemberRoutes } from '../../src/authorization/memberApi.js';
import { config, MemoryRepository } from '../helpers.js';
import { MemoryBoardOperations } from './operations.fixture.js';

describe('production route inventory without unapproved 010/011 tables', () => {
  it('mounts Board/membership only by default, even in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const repo = new MemoryBoardOperations();
    const app = await buildApp({ config: config(), repo: new MemoryRepository(), boardOperationsRepo: repo,
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    try {
      await app.ready();
      for (const [method, url] of [
        ['GET', '/api/boards/:boardId'], ['DELETE', '/api/boards/:boardId'],
        ['POST', '/api/boards/:boardId/members'], ['PATCH', '/api/boards/:boardId/members/:userId'],
        ['DELETE', '/api/boards/:boardId/members/:userId'],
      ] as const) expect(app.hasRoute({ method, url })).toBe(true);
      for (const [method, url] of [
        ['POST', '/api/boards/:boardId/lists'], ['PATCH', '/api/boards/:boardId/lists/:listId'], ['DELETE', '/api/boards/:boardId/lists/:listId'],
        ['POST', '/api/boards/:boardId/lists/:listId/cards'], ['PATCH', '/api/boards/:boardId/cards/:cardId'], ['DELETE', '/api/boards/:boardId/cards/:cardId'],
      ] as const) expect(app.hasRoute({ method, url })).toBe(false);
      expect(repo.execute).not.toHaveBeenCalled();
    } finally { await app.close(); vi.unstubAllEnvs(); }
  });
  it('refuses the fixture-only route opt-in outside test mode', async () => {
    const app = Fastify();
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await expect(registerMemberRoutes(app, { repo: new MemoryBoardOperations(), listCardFixtures: true }))
        .rejects.toThrow('restricted to test fixtures');
    } finally { await app.close(); vi.unstubAllEnvs(); }
  });
});
