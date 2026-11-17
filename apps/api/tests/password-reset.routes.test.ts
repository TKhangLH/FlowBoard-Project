import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { PasswordResetRepository } from '../src/password-reset/contracts.js';
import { config, MemoryRepository, origin } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function setup() {
  const resetRepo: PasswordResetRepository = {
    quota: vi.fn(async () => 0), issue: vi.fn(async () => {}), find: vi.fn(async () => undefined), reset: vi.fn(async () => false),
  };
  const lines: string[] = [];
  const app = await buildApp({ config: config(), repo: new MemoryRepository(), passwordResetRepo: resetRepo,
    passwords: { hash: vi.fn(async () => 'synthetic'), verify: vi.fn(async () => false) },
    logger: true, logStream: { write: line => { lines.push(line); } } });
  apps.push(app);
  return { app, resetRepo, lines };
}
describe('PBI-042 HTTP contract', () => {
  it.each(['/api/auth', '/auth'])('%s shares the envelope, no-store and limiter', async prefix => {
    const f = await setup();
    const response = await f.app.inject({ method: 'POST', url: `${prefix}/forgot-password`, headers: origin, payload: { email: '  SYNTHETIC@example.invalid ' } });
    expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject({ data: null, message: expect.any(String) });
    expect(response.headers['cache-control']).toBe('no-store');
    vi.mocked(f.resetRepo.quota).mockResolvedValue(900);
    const denied = await f.app.inject({ method: 'POST', url: `${prefix}/forgot-password`, headers: origin, payload: { email: 'synthetic@example.invalid' } });
    expect(denied.statusCode).toBe(429); expect(denied.headers['retry-after']).toBe('900');
    expect(denied.json()).toEqual({ error: { code: 'TOO_MANY_REQUESTS', message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' } });
  });
  it.each(['/api/auth', '/auth'])('%s rejects disallowed origin, non-JSON, invalid email and extra properties before quota', async prefix => {
    const f = await setup(); const url = `${prefix}/forgot-password`;
    expect((await f.app.inject({ method: 'POST', url, payload: { email: 'synthetic@example.invalid' } })).statusCode).toBe(403);
    expect((await f.app.inject({ method: 'POST', url, headers: { ...origin, 'content-type': 'text/plain' }, payload: 'synthetic' })).statusCode).toBe(415);
    for (const payload of [{ email: 'invalid' }, { email: 'synthetic@example.invalid', redirect: 'https://untrusted.invalid' }]) {
      expect((await f.app.inject({ method: 'POST', url, headers: origin, payload })).statusCode).toBe(400);
    }
    expect(f.resetRepo.quota).not.toHaveBeenCalled();
  });
  it('does not log email, token or password on success or failure', async () => {
    const f = await setup(); const email = `private-${randomBytes(8).toString('hex')}@example.invalid`;
    const token = randomBytes(32).toString('base64url'); const password = `Synthetic${randomBytes(8).toString('hex')}!`;
    vi.mocked(f.resetRepo.issue).mockRejectedValue(new Error(email));
    await f.app.inject({ method: 'POST', url: '/api/auth/forgot-password', headers: origin, payload: { email } });
    await f.app.inject({ method: 'POST', url: '/api/auth/reset-password', headers: origin, payload: { token, password, confirmPassword: password } });
    const log = f.lines.join(''); for (const secret of [email, token, password]) expect(log).not.toContain(secret);
    expect(log).toContain('password_reset_issue_failed');
  });
});
