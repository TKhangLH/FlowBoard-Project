import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createGoogleVerifier } from '../src/google-auth.js';
import { createPasswords } from '../src/password.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

const clientId = 'synthetic-client.apps.googleusercontent.com';
const identity = { sub: 'synthetic-subject', email: 'member@example.invalid',
  email_verified: true, hd: 'example.invalid', name: 'Synthetic Member' };
const googleVerifier = vi.fn(async (_credential: string) => identity);
const apps: FastifyInstance[] = [];
let passwords: Awaited<ReturnType<typeof createPasswords>>;

beforeAll(async () => { passwords = await createPasswords(config().argon2); });
afterEach(async () => {
  vi.unstubAllGlobals();
  googleVerifier.mockReset();
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function setup() {
  const repo = new MemoryRepository();
  const settings = { ...config(), googleClientId: clientId };
  googleVerifier.mockResolvedValue(identity);
  const app = await buildApp({ config: settings, repo, passwords, googleVerifier });
  apps.push(app);
  const tokens = createTokens(settings, () => new Date());
  const post = (path = '/api/auth/google', authorization?: string) => app.inject({
    method: 'POST', url: path, headers: authorization ? { ...origin, authorization } : origin,
    payload: { credential: 'synthetic-google-credential' },
  });
  return { app, repo, post, tokens };
}

describe('Google login and linking', () => {
  it('exposes the public client ID and reuses the account and FlowBoard refresh flow', async () => {
    const { app, repo, post } = await setup();
    const settings = await app.inject('/api/auth/google/config');
    expect(settings.json()).toEqual({ data: { clientId } });
    expect(settings.headers['cache-control']).toBe('no-store');

    const first = await post();
    expect(first.statusCode).toBe(200);
    const { user, accessToken } = first.json().data;
    expect(user).toMatchObject({ email: identity.email, isEmailVerified: true });
    expect(accessToken).toEqual(expect.any(String));
    expect(repo.users.get(user.id)?.passwordHash).toBeNull();
    const refresh = first.cookies.find(cookie => cookie.name === 'refresh_token');
    expect(refresh?.httpOnly).toBe(true);
    const response = await app.inject({ method: 'POST', url: '/api/auth/refresh',
      headers: { ...origin, cookie: `refresh_token=${refresh?.value}` } });
    expect(response.statusCode).toBe(200);

    googleVerifier.mockResolvedValue({ ...identity, email: 'renamed@example.invalid' });
    const next = await post();
    expect(next.json().data.user.id).toBe(user.id);
    expect(repo.users.size).toBe(1);
    const authorization = `Bearer ${next.json().data.accessToken}`;
    const status = await app.inject({ url: '/api/auth/google/link', headers: { authorization } });
    expect(status.json().data).toEqual({ linked: true, email: 'renamed@example.invalid', canUnlink: false });
    const unlink = await app.inject({ method: 'DELETE', url: '/api/auth/google/link', headers: { ...origin, authorization } });
    expect(unlink.statusCode).toBe(409);
    expect(repo.googleIdentities.size).toBe(1);
  });

  it('requires ownership of an existing FlowBoard account before linking', async () => {
    const { repo, post, tokens } = await setup();
    const user = { ...fixtureUser(null), email: identity.email };
    repo.users.set(user.id, user);
    expect((await post()).statusCode).toBe(409);
    expect(repo.googleIdentities.size).toBe(0);
    expect((await post('/api/auth/google/link')).statusCode).toBe(401);

    const pair = await tokens.issue(user.id, undefined, user.authVersion);
    const link = () => post('/api/auth/google/link', `Bearer ${pair.accessToken}`);
    googleVerifier.mockRejectedValueOnce(new Error('invalid synthetic credential'));
    expect((await link()).statusCode).toBe(400);
    googleVerifier.mockResolvedValueOnce({ ...identity, email: 'different@example.invalid' });
    expect((await link()).statusCode).toBe(403);
    expect((await link()).statusCode).toBe(200);
    expect((await link()).statusCode).toBe(200);
    expect((await post()).json().data.user.id).toBe(user.id);
    expect(repo.users.size).toBe(1);
  });

  it('rejects external origins, invalid tokens and signup with a third-party Google email', async () => {
    const { app, repo, post } = await setup();
    const crossOrigin = await app.inject({ method: 'POST', url: '/api/auth/google',
      headers: { origin: 'https://external.example.invalid' }, payload: { credential: 'synthetic' } });
    expect(crossOrigin.statusCode).toBe(403);
    expect(googleVerifier).not.toHaveBeenCalled();
    googleVerifier.mockRejectedValueOnce(new Error('invalid synthetic credential'));
    expect((await post()).statusCode).toBe(401);
    googleVerifier.mockResolvedValue({ ...identity, hd: '' });
    expect((await post()).statusCode).toBe(403);
    expect(repo.users.size).toBe(0);
  });

  it('reads and unlinks only the signed-in account if it has a working password', async () => {
    const { app, repo, post, tokens } = await setup();
    const path = '/api/auth/google/link';
    const password = 'Synthetic-only-42!';
    const user = { ...fixtureUser(await passwords.hash(password)), email: identity.email };
    repo.users.set(user.id, user);
    const { accessToken } = await tokens.issue(user.id, undefined, user.authVersion);
    const authorization = `Bearer ${accessToken}`;
    const status = () => app.inject({ url: path, headers: { authorization } });
    expect((await app.inject(path)).statusCode).toBe(401);
    expect((await status()).json().data).toEqual({ linked: false });

    const expected = { linked: true, email: identity.email, canUnlink: true };
    expect((await post(path, authorization)).json().data).toEqual(expected);
    expect((await status()).headers['cache-control']).toBe('no-store');
    expect((await status()).json().data).toEqual(expected);
    const unlink = (headers: Record<string, string>) => app.inject({ method: 'DELETE', url: path, headers });
    expect((await unlink(origin)).statusCode).toBe(401);
    expect((await unlink({ origin: 'https://other.example.invalid', authorization })).statusCode).toBe(403);
    expect((await unlink({ ...origin, authorization })).json().data).toEqual({ linked: false });
    expect((await unlink({ ...origin, authorization })).json().data).toEqual({ linked: false });
    expect((await status()).json().data).toEqual({ linked: false });
    expect((await post()).statusCode).toBe(409);
    const passwordLogin = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: origin, payload: { email: user.email, password } });
    expect(passwordLogin.json().data.user.id).toBe(user.id);
  });

  it('rolls back a first login if storing the FlowBoard session fails', async () => {
    const { repo, post } = await setup();
    repo.failInsert = true;
    expect((await post()).statusCode).toBe(503);
    expect(repo.users.size).toBe(0);
    expect(repo.googleIdentities.size).toBe(0);
    repo.failInsert = false;
    expect((await post()).statusCode).toBe(200);
  });
});

it('verifies Google issuer, audience, expiry and signature using the public key set', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...await exportJWK(publicKey), kid: 'synthetic-key', alg: 'RS256' };
  const fetchKeys = vi.fn(async () => Response.json({ keys: [jwk] }));
  vi.stubGlobal('fetch', fetchKeys);
  const verify = createGoogleVerifier(clientId);
  const sign = (audience: string, issuer: string, expiration: string, key = privateKey) =>
    new SignJWT(identity).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .setIssuer(issuer).setAudience(audience).setExpirationTime(expiration).sign(key);
  const issuer = 'https://accounts.google.com';
  await expect(verify(await sign(clientId, issuer, '5 min'))).resolves.toEqual(identity);
  await expect(verify(await sign('different-client', issuer, '5 min'))).rejects.toThrow();
  await expect(verify(await sign(clientId, 'https://external.example.invalid', '5 min'))).rejects.toThrow();
  await expect(verify(await sign(clientId, issuer, '5 min ago'))).rejects.toThrow();
  const wrong = await generateKeyPair('RS256');
  await expect(verify(await sign(clientId, issuer, '5 min', wrong.privateKey))).rejects.toThrow();
  expect(fetchKeys).toHaveBeenCalledTimes(1);
});
