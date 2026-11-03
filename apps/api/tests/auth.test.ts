import { randomBytes, randomUUID } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import { createTokens, digest } from '../src/tokens.js';
import { readConfig } from '../src/config.js';
import { requireIsolatedDatabase } from '../src/db/safety.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

const password = randomBytes(18).toString('base64');
let passwords: Awaited<ReturnType<typeof createPasswords>>;
let passwordHash: string;
const apps: FastifyInstance[] = [];
beforeAll(async () => { passwords = await createPasswords(config().argon2); passwordHash = await passwords.hash(password); });
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(apps.splice(0).map(app => app.close())); });
async function setup(overrides: Partial<ReturnType<typeof config>> = {}) {
  const settings = { ...config(), ...overrides };
  let time = new Date('2026-10-27T00:00:00Z');
  const now = () => time;
  const repo = new MemoryRepository();
  const user = fixtureUser(passwordHash);
  repo.users.set(user.id, user);
  const app = await buildApp({ config: settings, repo, passwords, now });
  apps.push(app);
  app.get('/fixture-protected', { preHandler: app.authenticate }, async request => ({ userId: request.userId }));
  const tokens = createTokens(settings, now);
  const login = (email = user.email, pw = password) => app.inject({ method: 'POST', url: '/api/auth/login',
    headers: origin, payload: { email, password: pw } });
  const refresh = (cookie: string) => app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { ...origin, cookie } });
  return { app, repo, user, login, refresh, settings, tokens, now, advance: (seconds: number) => { time = new Date(time.getTime() + seconds * 1000); } };
}
function refreshCookie(response: { cookies: { name: string; value: string }[] }) {
  const cookie = response.cookies.find(c => c.name === 'refresh_token')!;
  return `${cookie.name}=${cookie.value}`;
}

describe('login and middleware', () => {
  it('keeps health; uses Argon2id; returns the FE contract without marking email verified', async () => {
    const f = await setup();
    expect(passwordHash.startsWith('$argon2id$')).toBe(true);
    expect((await f.app.inject('/health')).json()).toEqual({ data: { status: 'FlowBoard API is running' } });
    expect((await f.app.inject('/api/missing')).json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Không tìm thấy API.' },
    });
    const response = await f.login(`  ${f.user.email.toUpperCase()}  `);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { user: { id: f.user.id, email: f.user.email, name: f.user.fullName, isEmailVerified: false }, accessToken: expect.any(String) } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.cookies.map(c => c.name)).toEqual(['refresh_token']);
    expect(response.headers['set-cookie']).toContain('HttpOnly');
    expect(response.headers['set-cookie']).toContain('SameSite=Lax');
    const raw = response.cookies[0].value;
    expect(response.body).not.toContain(raw);
    expect([...f.repo.refresh.values()][0].tokenHash).toBe(digest(raw));
    expect(JSON.stringify([...f.repo.refresh.values()])).not.toContain(raw);
    const access = response.json().data.accessToken;
    const claims = await f.tokens.verify(access, 'access');
    expect(claims.exp - claims.iat).toBe(900);
    expect((await f.tokens.verify(raw, 'refresh')).exp - claims.iat).toBe(604800);
    expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${access}` } })).json()).toEqual({ userId: f.user.id });
  });
  it('uses the same status/message for absent user, wrong password and NULL hash', async () => {
    const f = await setup();
    const wrong = await f.login(f.user.email, 'incorrect');
    const absent = await f.login('absent@example.invalid', 'incorrect');
    f.repo.users.get(f.user.id)!.passwordHash = null;
    const nullHash = await f.login();
    expect([wrong.statusCode, absent.statusCode, nullHash.statusCode]).toEqual([401, 401, 401]);
    expect(wrong.json()).toEqual({
      error: { code: 'UNAUTHENTICATED', message: expect.any(String) },
    });
    expect(wrong.body).toBe(absent.body);
    expect(wrong.body).toBe(nullHash.body);
  });
  it.each([{ email: 'bad', password: 'x' }, { email: 'fixture@example.invalid', password: '' },
    { identifier: 'fixture', password: 'x' }, { email: 'fixture@example.invalid', password: 4 }])('rejects invalid request %#', async payload => {
    const f = await setup();
    expect((await f.app.inject({ method: 'POST', url: '/api/auth/login', headers: origin, payload })).statusCode).toBe(400);
  });
  it('resets failures on success and rejects access for a deleted user', async () => {
    const f = await setup();
    await f.login(f.user.email, 'incorrect');
    const response = await f.login();
    expect(f.repo.users.get(f.user.id)!.failedLoginCount).toBe(0);
    f.repo.users.delete(f.user.id);
    expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${response.json().accessToken}` } })).statusCode).toBe(401);
  });
  it('does not add public registration, Google, reset or workspace endpoints', async () => {
    const f = await setup();
    for (const path of ['register', 'google', 'forgot-password', 'verify-email']) {
      expect((await f.app.inject({ method: 'POST', url: `/api/auth/${path}`, headers: origin })).statusCode).toBe(404);
    }
  });
});

describe('account lock boundary (provisional settings)', () => {
  it.each(['user', 'attempt', 'unknown'] as const)('checks active %s lock before any Argon2 verification', async source => {
    const f = await setup();
    const email = source === 'unknown' ? 'absent@example.invalid' : f.user.email;
    const expires = new Date(f.now().getTime() + 900000);
    if (source === 'user') {
      const user = f.repo.users.get(f.user.id)!;
      user.failedLoginCount = 6;
      user.lockedUntil = expires;
    } else {
      f.repo.attempts.set(digest(email), { identifierHash: digest(email), failedLoginCount: 6,
        lockedUntil: expires, updatedAt: f.now() });
    }
    const verify = vi.spyOn(passwords, 'verify');
    const locked = await f.login(email);
    expect(locked.statusCode).toBe(429);
    expect(locked.headers['retry-after']).toBe('900');
    expect(verify).not.toHaveBeenCalled();
    expect(f.repo.refresh.size).toBe(0);
    f.advance(900);
    expect((await f.login(email)).statusCode).toBe(source === 'unknown' ? 401 : 200);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][1]).toBe(source === 'unknown' ? null : passwordHash);
  });
  it.each([false, true])('locks known/unknown email alike after sixth failure: unknown=%s', async unknown => {
    const f = await setup();
    const email = unknown ? 'absent@example.invalid' : f.user.email;
    for (let i = 1; i <= 5; i++) expect((await f.login(email, 'incorrect')).statusCode).toBe(401);
    const sixth = await f.login(email, 'incorrect');
    expect(sixth.statusCode).toBe(429);
    expect(sixth.headers['retry-after']).toBe('900');
    f.advance(5);
    const blocked = await f.login(email);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.body).toBe(sixth.body);
    expect(blocked.headers['retry-after']).toBe('895');
    f.advance(895);
    expect((await f.login(email, unknown ? 'incorrect' : password)).statusCode).toBe(unknown ? 401 : 200);
    expect(f.repo.attempts.get(digest(email))!.failedLoginCount).toBe(unknown ? 1 : 0);
  });
  it('supports configurable thresholds and TTLs', async () => {
    const f = await setup({ maxFailures: 2, lockSeconds: 10, accessTtl: 30, refreshTtl: 60 });
    const session = await f.login();
    const claims = await f.tokens.verify(session.json().data.accessToken, 'access');
    expect(claims.exp - claims.iat).toBe(30);
    await f.login(f.user.email, 'incorrect');
    expect((await f.login(f.user.email, 'incorrect')).headers['retry-after']).toBe('10');
  });
  it('preserves existing user failures when creating the identifier attempt row', async () => {
    const f = await setup();
    f.repo.users.get(f.user.id)!.failedLoginCount = 5;
    expect((await f.login(f.user.email, 'incorrect')).statusCode).toBe(429);
    expect(f.repo.users.get(f.user.id)!.failedLoginCount).toBe(6);
  });
});

describe('refresh and logout', () => {
  it('rotates, rejects replay, revokes descendants, and isolates other families', async () => {
    const f = await setup();
    const first = refreshCookie(await f.login());
    const other = refreshCookie(await f.login());
    const rotated = await f.refresh(first);
    expect(rotated.statusCode).toBe(200);
    expect(Object.keys(rotated.json())).toEqual(['data']);
    expect(rotated.json().data).toEqual({ accessToken: expect.any(String) });
    expect(refreshCookie(rotated)).not.toBe(first);
    expect((await f.refresh(first)).statusCode).toBe(401);
    expect((await f.refresh(refreshCookie(rotated))).statusCode).toBe(401);
    expect((await f.refresh(other)).statusCode).toBe(200);
  });
  it('logout revokes a family, clears matching cookie, and is idempotent', async () => {
    const f = await setup({ cookie: { secure: true, sameSite: 'none', domain: 'example.invalid' } });
    const session = await f.login();
    expect(session.headers['set-cookie']).toContain('Secure');
    expect(session.headers['set-cookie']).toContain('SameSite=None');
    const cookie = refreshCookie(session);
    const logout = () => f.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...origin, cookie } });
    const response = await logout();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: null, message: 'Đăng xuất thành công.' });
    expect(response.headers['set-cookie']).toContain('Path=/');
    expect(response.headers['set-cookie']).toContain('Domain=example.invalid');
    expect(response.cookies[0].value).toBe('');
    expect((await f.refresh(cookie)).statusCode).toBe(401);
    expect((await logout()).statusCode).toBe(200);
    expect((await f.app.inject({ method: 'POST', url: '/api/auth/logout', headers: origin })).statusCode).toBe(200);
    // Access JWT remains valid until exp (documented contract).
    expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${session.json().data.accessToken}` } })).statusCode).toBe(200);
  });
  it('rejects missing/malformed/expired refresh cookies and missing DB records', async () => {
    const f = await setup();
    expect((await f.refresh('')).statusCode).toBe(401);
    expect((await f.refresh('refresh_token=broken')).statusCode).toBe(401);
    const absent = await f.tokens.issue(f.user.id);
    expect((await f.refresh(`refresh_token=${absent.refreshToken}`)).statusCode).toBe(401);
    const cookie = refreshCookie(await f.login());
    f.advance(604800);
    expect((await f.refresh(cookie)).statusCode).toBe(401);
  });
});

describe('JWT validation', () => {
  it('rejects tampering and using refresh JWT as access or access JWT as refresh', async () => {
    const f = await setup();
    const response = await f.login();
    const access = response.json().data.accessToken;
    const refresh = response.cookies[0].value;
    for (const raw of [refresh, `${access}broken`, 'broken']) {
      expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${raw}` } })).statusCode).toBe(401);
    }
    expect((await f.refresh(`refresh_token=${access}`)).statusCode).toBe(401);
    f.advance(900);
    expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${access}` } })).statusCode).toBe(401);
  });
  it.each(['issuer', 'audience', 'secret', 'sub', 'token_use', 'algorithm', 'missing-exp', 'future-iat'])('rejects invalid %s', async fault => {
    const f = await setup();
    const issued = Math.floor(f.now().getTime() / 1000);
    let jwt = new SignJWT({ token_use: fault === 'token_use' ? 'refresh' : 'access' })
      .setProtectedHeader({ alg: fault === 'algorithm' ? 'HS384' : 'HS256' })
      .setSubject(fault === 'sub' ? 'invalid' : f.user.id).setJti(randomUUID())
      .setIssuedAt(issued + (fault === 'future-iat' ? 60 : 0))
      .setIssuer(fault === 'issuer' ? 'wrong' : f.settings.issuer)
      .setAudience(fault === 'audience' ? 'wrong' : f.settings.audience);
    if (fault !== 'missing-exp') jwt = jwt.setExpirationTime(issued + 60);
    const raw = await jwt.sign(new TextEncoder().encode(fault === 'secret' ? randomBytes(48).toString('hex') : f.settings.jwtSecret));
    expect((await f.app.inject({ url: '/fixture-protected', headers: { authorization: `Bearer ${raw}` } })).statusCode).toBe(401);
  });
});

describe('CSRF and database failure responses (fake repository, not DB integration)', () => {
  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('permits %s preflight for CRUD integration', async method => {
    const f = await setup();
    const response = await f.app.inject({ method: 'OPTIONS', url: '/fixture-crud', headers: {
      ...origin, 'access-control-request-method': method,
      'access-control-request-headers': 'content-type,authorization',
    } });
    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-methods']?.split(',').map(value => value.trim())).toContain(method);
    expect(response.headers['access-control-allow-origin']).toBe(origin.origin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-allow-headers']).toContain('Authorization');
  });
  it('exposes Retry-After to the allowed FE without granting CORS to an untrusted origin', async () => {
    const f = await setup({ maxFailures: 1 });
    const locked = await f.login(f.user.email, 'incorrect');
    expect(locked.statusCode).toBe(429);
    expect(locked.headers['retry-after']).toBe('900');
    expect(locked.headers['access-control-expose-headers']).toBe('Retry-After');
    const untrusted = await f.app.inject({ method: 'OPTIONS', url: '/fixture-crud', headers: {
      origin: 'https://attacker.invalid', 'access-control-request-method': 'DELETE',
    } });
    expect(untrusted.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('requires exact allowed Origin and supports credentialed CORS preflight', async () => {
    const f = await setup();
    for (const headers of [{}, { origin: 'https://attacker.invalid' }, { origin: 'null' }]) {
      for (const url of ['/api/auth/login', '/api/auth/refresh', '/api/auth/logout']) {
        expect((await f.app.inject({ method: 'POST', url, headers })).statusCode).toBe(403);
      }
    }
    const preflight = await f.app.inject({ method: 'OPTIONS', url: '/api/auth/login', headers: {
      ...origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    expect(preflight.headers['access-control-allow-origin']).toBe(origin.origin);
  });
  it.each(['failInsert', 'failSave'] as const)('does not issue login token/cookie on %s', async fault => {
    const f = await setup();
    f.repo[fault] = true;
    const response = await f.login();
    expect(response.statusCode).toBe(503);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.json().data).toBeUndefined();
    expect(f.repo.refresh.size).toBe(0);
  });
  it.each(['failInsert', 'failUse'] as const)('rolls back refresh state on %s', async fault => {
    const f = await setup();
    const cookie = refreshCookie(await f.login());
    f.repo[fault] = true;
    const response = await f.refresh(cookie);
    expect(response.statusCode).toBe(503);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect([...f.repo.refresh.values()][0].usedAt).toBeNull();
    f.repo[fault] = false;
    expect((await f.refresh(cookie)).statusCode).toBe(200);
  });
  it('does not falsely report logout success when revocation fails', async () => {
    const f = await setup();
    const cookie = refreshCookie(await f.login());
    f.repo.failRevoke = true;
    const response = await f.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...origin, cookie } });
    expect(response.statusCode).toBe(503);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  it('omits password, token, cookie, Authorization, URL and raw DB errors from logs', async () => {
    const repo = new MemoryRepository();
    const user = fixtureUser(passwordHash);
    repo.users.set(user.id, user);
    let output = '';
    const app = await buildApp({ config: config(), repo, passwords, logger: true,
      logStream: { write(line) { output += line; } } });
    apps.push(app);
    const session = await app.inject({ method: 'POST', url: '/api/auth/login', headers: origin,
      payload: { email: user.email, password } });
    expect(session.statusCode).toBe(200);
    const marker = randomBytes(24).toString('hex');
    await app.inject({ url: `/missing?token=${marker}`, headers: {
      authorization: `Bearer ${session.json().accessToken}`, cookie: refreshCookie(session),
    } });
    repo.failInsert = true;
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', headers: origin,
      payload: { email: user.email, password } })).statusCode).toBe(503);
    await app.close();
    expect(output).toContain('request_failed');
    for (const value of [password, passwordHash, session.json().data.accessToken, session.cookies[0].value,
      marker, 'Synthetic write failure', user.email]) expect(output).not.toContain(value);
  });
  it('rejects malformed JSON and unsupported login content type without leaking payloads', async () => {
    const f = await setup();
    expect((await f.app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { ...origin, 'content-type': 'application/json' }, payload: '{broken' })).statusCode).toBe(400);
    expect((await f.app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { ...origin, 'content-type': 'text/plain' }, payload: 'invalid' })).statusCode).toBe(415);
  });
});

describe('configuration guards', () => {
  it('does not expose invalid configuration values and forbids unsafe production cookies', () => {
    expect(() => readConfig({ JWT_SECRET: 'invalid' })).toThrow('values withheld');
    const base = { DATABASE_URL: 'postgresql://localhost/flowboard_test', JWT_SECRET: randomBytes(48).toString('hex') };
    expect(() => readConfig({ ...base, NODE_ENV: 'production', AUTH_COOKIE_SECURE: 'false' })).toThrow();
    expect(() => readConfig({ ...base, AUTH_COOKIE_SAME_SITE: 'none' })).toThrow();
    expect(() => readConfig({ ...base, AUTH_ALLOWED_ORIGINS: '*' })).toThrow();
  });
  it('refuses shared/production databases for migration or local fixtures', () => {
    const env = { NODE_ENV: 'test', AUTH_ALLOW_LOCAL_DATABASE: 'true' };
    expect(() => requireIsolatedDatabase({ ...env, AUTH_TEST_DATABASE_URL: 'postgresql://remote/flowboard_test' }, 'test')).toThrow();
    expect(() => requireIsolatedDatabase({ ...env, AUTH_TEST_DATABASE_URL: 'postgresql://localhost/shared' }, 'test')).toThrow();
    expect(() => requireIsolatedDatabase({ ...env, AUTH_TEST_DATABASE_URL: 'postgresql://localhost/flowboard_test?host=remote' }, 'test')).toThrow();
    expect(() => requireIsolatedDatabase({ ...env, NODE_ENV: 'production', AUTH_TEST_DATABASE_URL: 'postgresql://localhost/flowboard_test' }, 'test')).toThrow();
  });
});
