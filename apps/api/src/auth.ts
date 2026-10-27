import { randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import argon2 from 'argon2';
import type { Config } from './config.js';
import { users } from './db/schema.js';
import { db } from './db/db.js';
import { eq } from 'drizzle-orm';

const key = (secret: string) => new TextEncoder().encode(secret);

export async function hashPassword(password: string) {
  return argon2.hash(password);
}

export async function verifyPassword(password: string, hash: string | null) {
  if (!hash) return false;
  return argon2.verify(hash, password);
}

export function createAccessToken(config: Config, userId: string, issued: number) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setJti(randomUUID())
    .setIssuedAt(issued)
    .setExpirationTime(issued + config.accessTtl)
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .sign(key(config.jwtSecret));
}

export async function verifyAccessToken(config: Config, raw: string) {
  const { payload } = await jwtVerify(raw, key(config.jwtSecret), {
    algorithms: ['HS256'],
    issuer: config.issuer,
    audience: config.audience,
    requiredClaims: ['sub', 'jti', 'iat', 'exp'],
  });
  return payload as { sub: string; jti: string; iat: number; exp: number };
}

export async function authenticateUser(email: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (!user) return null;
  const ok = await verifyPassword(password, user.passwordHash);
  return ok ? user : null;
}
