import { z } from 'zod';

const positive = (fallback: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().positive().max(max).default(fallback);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: positive(3001),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1).default('flowboard-api'),
  JWT_AUDIENCE: z.string().min(1).default('flowboard-web'),
  AUTH_ACCESS_TTL_SECONDS: positive(900),
  AUTH_REFRESH_TTL_SECONDS: positive(604800),
  AUTH_MAX_FAILURES: positive(6),
  AUTH_LOCK_SECONDS: positive(900),
  AUTH_ATTEMPT_RETENTION_SECONDS: positive(604800),
  AUTH_ATTEMPT_CLEANUP_INTERVAL_SECONDS: positive(600, 86400),
  AUTH_ATTEMPT_CLEANUP_BATCH_SIZE: positive(500, 1000),
  AUTH_COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  AUTH_COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  AUTH_COOKIE_DOMAIN: z.string().min(1).optional(),
  AUTH_ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  GOOGLE_CLIENT_ID: z.string().trim().regex(/^[\w-]+\.apps\.googleusercontent\.com$/).optional().or(z.literal('')),
  ARGON2_MEMORY_COST: positive(19456),
  ARGON2_TIME_COST: positive(2),
  ARGON2_PARALLELISM: positive(1),
});

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error('Invalid application configuration (values withheld)');
  const value = parsed.data;
  const secure = value.AUTH_COOKIE_SECURE === undefined
    ? value.NODE_ENV === 'production' : value.AUTH_COOKIE_SECURE === 'true';
  const origins = value.AUTH_ALLOWED_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean);
  if (origins.length === 0 || origins.some(origin => {
    try { return new URL(origin).origin !== origin || !/^https?:/.test(origin); }
    catch { return true; }
  })) throw new Error('Explicit HTTP(S) origins required');
  if ((!secure && value.NODE_ENV === 'production') || (!secure && value.AUTH_COOKIE_SAME_SITE === 'none')) {
    throw new Error('Secure cookies required for production and SameSite=None');
  }
  if (value.NODE_ENV === 'production' && origins.some(origin => !origin.startsWith('https://'))) {
    throw new Error('HTTPS origins required in production');
  }
  return {
    port: value.PORT,
    databaseUrl: value.DATABASE_URL,
    jwtSecret: value.JWT_SECRET,
    issuer: value.JWT_ISSUER,
    audience: value.JWT_AUDIENCE,
    accessTtl: value.AUTH_ACCESS_TTL_SECONDS,
    refreshTtl: value.AUTH_REFRESH_TTL_SECONDS,
    maxFailures: value.AUTH_MAX_FAILURES,
    lockSeconds: value.AUTH_LOCK_SECONDS,
    attemptRetentionSeconds: value.AUTH_ATTEMPT_RETENTION_SECONDS,
    attemptCleanupIntervalSeconds: value.AUTH_ATTEMPT_CLEANUP_INTERVAL_SECONDS,
    attemptCleanupBatchSize: value.AUTH_ATTEMPT_CLEANUP_BATCH_SIZE,
    cookie: { secure, sameSite: value.AUTH_COOKIE_SAME_SITE, domain: value.AUTH_COOKIE_DOMAIN },
    origins,
    googleClientId: value.GOOGLE_CLIENT_ID || undefined,
    argon2: { memoryCost: value.ARGON2_MEMORY_COST, timeCost: value.ARGON2_TIME_COST,
      parallelism: value.ARGON2_PARALLELISM },
  };
}
export type Config = ReturnType<typeof readConfig>;
