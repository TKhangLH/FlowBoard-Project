import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { createTokens } from '../src/tokens.js';
import { buildApp } from '../src/app.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

describe('PBI-042 token version migration', () => {
  it('accepts legacy JWT only at version zero and rejects it after a reset version increment', async () => {
    const settings = config(); const now = new Date(); const seconds = Math.floor(now.getTime() / 1000);
    const repo = new MemoryRepository(); const user = fixtureUser(null); repo.users.set(user.id, user);
    const raw = await new SignJWT({ token_use: 'access' }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(user.id).setJti(randomUUID()).setIssuedAt(seconds).setExpirationTime(seconds + 900)
      .setIssuer(settings.issuer).setAudience(settings.audience).sign(new TextEncoder().encode(settings.jwtSecret));
    const app = await buildApp({ config: settings, repo, passwords: { hash: async () => 'synthetic', verify: async () => false } });
    app.get('/api/version-protected', { preHandler: app.authenticate }, async () => ({ ok: true }));
    const request = () => app.inject({ url: '/api/version-protected', headers: { authorization: `Bearer ${raw}` } });
    try {
      expect((await request()).statusCode).toBe(200);
      user.authVersion = 1;
      expect((await request()).statusCode).toBe(401);
      const tokens = createTokens(settings, () => now); const pair = await tokens.issue(user.id, undefined, 1);
      expect((await tokens.verify(pair.accessToken, 'access')).auth_version).toBe(1);
      expect((await tokens.verify(pair.refreshToken, 'refresh')).auth_version).toBe(1);
      expect((await app.inject({ url: '/api/version-protected', headers: { authorization: `Bearer ${pair.accessToken}` } })).statusCode).toBe(200);
    } finally { await app.close(); }
  });
  it('rejects legacy refresh JWT when user version changed even if its record remains', async () => {
    const settings = config(); const repo = new MemoryRepository(); const user = fixtureUser(null); repo.users.set(user.id, user);
    const pair = await createTokens(settings, () => new Date()).issue(user.id);
    repo.refresh.set(pair.record.id, pair.record); user.authVersion = 1;
    const app = await buildApp({ config: settings, repo, passwords: { hash: async () => 'synthetic', verify: async () => false } });
    try {
      const result = await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { ...origin, cookie: `refresh_token=${pair.refreshToken}` } });
      expect(result.statusCode).toBe(401); expect(repo.refresh.size).toBe(1);
    } finally { await app.close(); }
  });
});
