import { z } from 'zod';

const positive = (fallback: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().positive().max(max).default(fallback);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: positive(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  JWT_ISSUER: z.string().min(1).default('flowboard-api'),
  JWT_AUDIENCE: z.string().min(1).default('flowboard-web'),
  AUTH_ACCESS_TTL_SECONDS: positive(900),
  AUTH_REFRESH_TTL_SECONDS: positive(604800),
});

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) throw new Error('Invalid application configuration (values withheld)');
  const value = parsed.data;
  return {
    port: value.PORT,
    databaseUrl: value.DATABASE_URL,
    jwtSecret: value.JWT_SECRET,
    issuer: value.JWT_ISSUER,
    audience: value.JWT_AUDIENCE,
    accessTtl: value.AUTH_ACCESS_TTL_SECONDS,
    refreshTtl: value.AUTH_REFRESH_TTL_SECONDS,
  };
}
export type Config = ReturnType<typeof readConfig>;