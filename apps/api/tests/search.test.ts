import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

describe('PBI-047 search HTTP boundary', () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });
  async function setup() {
    const settings = config(), repo = new MemoryRepository(), user = fixtureUser(null);
    repo.users.set(user.id, user);
    const search = vi.fn().mockRejectedValue(new Error('Synthetic private SQL details'));
    app = await buildApp({ config: settings, repo, searchRepo: { search },
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    await app.ready();
    const token = (await createTokens(settings, () => new Date()).issue(user.id)).accessToken;
    return { search, token, user, repo };
  }
  it('rejects missing, invalid and revoked sessions before repository access', async () => {
    const { search } = await setup();
    for (const authorization of ['', 'Bearer invalid']) {
      const response = await app.inject({ url: '/api/search?q=task', headers: { authorization } });
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('UNAUTHENTICATED');
    }
    expect(search).not.toHaveBeenCalled();
  });
  it('BDD 6: invalid input never calls the search repository', async () => {
    const { search, token } = await setup();
    for (const query of ['', 'q=', 'q=%20%20', 'q=a', 'q=%C4%91', `q=${'a'.repeat(101)}`,
      'q=task&type=list', 'q=task&boardId=no', 'q=task&page=0', 'q=task&page=-1',
      'q=task&page=1.5', 'q=task&page=1e2', 'q=task&page=9999999999999999',
      'q=task&limit=0', 'q=task&limit=51', 'q=task&limit=2.5', 'q=task&limit=',
      'q=task&q=other', 'q=task&userId=spoof', 'q=task%00']) {
      const response = await app.inject({ url: `/api/search?${query}`, headers: { authorization: `Bearer ${token}` } });
      expect(response.statusCode, query).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    expect(search).not.toHaveBeenCalled();
  });
  it('passes trusted identity and normalized input; does not expose driver errors', async () => {
    const { search, token, user } = await setup();
    const response = await app.inject({ url: `/api/search?q=${encodeURIComponent('  Thiết kế  '.normalize('NFD'))}`,
      headers: { authorization: `Bearer ${token}` } });
    expect(search).toHaveBeenCalledWith(user.id, { q: 'Thiết kế', type: 'all', page: 1, limit: 20 });
    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INTERNAL_ERROR');
    expect(response.body).not.toContain('SQL');
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('accepts Unicode code points and boundary limits', async () => {
    const { search, token } = await setup();
    search.mockResolvedValue({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } });
    for (const q of ['😀😀', 'é'.repeat(100).normalize('NFD')]) {
      const response = await app.inject({ url: `/api/search?q=${encodeURIComponent(q)}&limit=50`,
        headers: { authorization: `Bearer ${token}` } });
      expect(response.statusCode).toBe(200);
    }
    expect(search).toHaveBeenCalledTimes(2);
  });
  it('rejects a revoked access token before search', async () => {
    const { search, token, user, repo } = await setup();
    repo.users.get(user.id)!.authVersion++;
    const response = await app.inject({ url: '/api/search?q=task', headers: { authorization: `Bearer ${token}` } });
    expect(response.statusCode).toBe(401);
    expect(search).not.toHaveBeenCalled();
  });
});
