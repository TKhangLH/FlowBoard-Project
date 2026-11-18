import { createHash, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import type { Config } from './config.js';
import type { Refresh } from './repository.js';

const claims = z.object({ sub: z.uuid(), jti: z.uuid(), token_use: z.enum(['access', 'refresh']),
  exp: z.number().int(), iat: z.number().int(), auth_version: z.number().int().nonnegative().default(0) });
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export function createTokens(config: Config, now: () => Date) {
  const key = new TextEncoder().encode(config.jwtSecret);
  async function sign(sub: string, tokenUse: 'access' | 'refresh', ttl: number, id: string, issued: number, version: number) {
    return new SignJWT({ token_use: tokenUse, auth_version: version }).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(sub).setJti(id).setIssuedAt(issued).setExpirationTime(issued + ttl)
      .setIssuer(config.issuer).setAudience(config.audience).sign(key);
  }
  return {
    async verify(raw: string, use: 'access' | 'refresh') {
      const { payload } = await jwtVerify(raw, key, { algorithms: ['HS256'], issuer: config.issuer,
        audience: config.audience, currentDate: now(), requiredClaims: ['sub', 'jti', 'iat', 'exp', 'token_use'] });
      const parsed = claims.parse(payload);
      if (parsed.token_use !== use || parsed.iat > Math.floor(now().getTime() / 1000)) throw new Error('Invalid token');
      return parsed;
    },
    async issue(userId: string, familyId: string = randomUUID(), authVersion = 0) {
      const issued = Math.floor(now().getTime() / 1000);
      const id = randomUUID();
      const accessToken = await sign(userId, 'access', config.accessTtl, randomUUID(), issued, authVersion);
      const refreshToken = await sign(userId, 'refresh', config.refreshTtl, id, issued, authVersion);
      const record: Refresh = { id, userId, familyId, tokenHash: digest(refreshToken),
        createdAt: new Date(issued * 1000), expiresAt: new Date((issued + config.refreshTtl) * 1000),
        usedAt: null, revokedAt: null };
      return { accessToken, refreshToken, record };
    },
  };
}
export type Tokens = ReturnType<typeof createTokens>;
