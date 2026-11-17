import { z } from 'zod';

const positive = (fallback: number, max: number) => z.coerce.number().int().positive().max(max).default(fallback);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  EMAIL_ENV: z.enum(['local', 'staging', 'production']).optional(),
  SMTP_HOST: z.string().trim().min(1).max(253).regex(/^[a-zA-Z0-9.:-]+$/),
  SMTP_PORT: positive(1025, 65535),
  SMTP_USER: z.string().min(1).optional(), SMTP_PASS: z.string().min(1).optional(),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_TIMEOUT_MS: positive(15000, 120000),
  MAIL_FROM: z.email().max(254),
  EMAIL_APP_URL: z.url(),
  EMAIL_PAYLOAD_KEY: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
  MAIL_QUEUE_MAX_ATTEMPTS: positive(3, 20),
  MAIL_QUEUE_BASE_DELAY_MS: positive(1000, 86400000),
  MAIL_QUEUE_MAX_DELAY_MS: positive(300000, 86400000),
  MAIL_QUEUE_POLL_MS: positive(1000, 60000),
  MAIL_QUEUE_BATCH_SIZE: positive(10, 100),
  MAIL_QUEUE_LEASE_MS: positive(90000, 900000),
  MAIL_QUEUE_TTL_SECONDS: positive(86400, 604800),
  MAIL_QUEUE_RETENTION_SECONDS: positive(604800, 2592000),
});

export function readEmailConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  const invalid = () => new Error('Invalid email configuration (values withheld)');
  if (!parsed.success) throw invalid();
  const v = parsed.data;
  const environment = v.EMAIL_ENV ?? (v.NODE_ENV === 'production' ? 'production' : 'local');
  if (v.NODE_ENV === 'production' && environment === 'local') throw invalid();
  const appUrl = new URL(v.EMAIL_APP_URL);
  const secure = v.SMTP_SECURE === undefined ? v.SMTP_PORT === 465 : v.SMTP_SECURE === 'true';
  const local = environment === 'local';
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(appUrl.hostname);
  if (!['https:', 'http:'].includes(appUrl.protocol) || appUrl.username || appUrl.password
    || appUrl.search || appUrl.hash || appUrl.pathname !== '/'
    || (appUrl.protocol !== 'https:' && !(local && loopback))
    || (!local && (!v.SMTP_USER || !v.SMTP_PASS))
    || (!!v.SMTP_USER !== !!v.SMTP_PASS)
    || (v.SMTP_PORT === 465 && !secure)
    || v.MAIL_QUEUE_BASE_DELAY_MS > v.MAIL_QUEUE_MAX_DELAY_MS
    || v.MAIL_QUEUE_LEASE_MS < v.SMTP_TIMEOUT_MS + 5000) throw invalid();
  const payloadKey = Buffer.from(v.EMAIL_PAYLOAD_KEY, 'base64');
  if (payloadKey.length !== 32 || payloadKey.toString('base64') !== v.EMAIL_PAYLOAD_KEY) throw invalid();
  return {
    environment, appUrl: appUrl.origin, payloadKey, from: v.MAIL_FROM,
    smtp: { host: v.SMTP_HOST, port: v.SMTP_PORT, secure, requireTLS: !local,
      user: v.SMTP_USER, pass: v.SMTP_PASS, timeoutMs: v.SMTP_TIMEOUT_MS },
    maxAttempts: v.MAIL_QUEUE_MAX_ATTEMPTS, baseDelayMs: v.MAIL_QUEUE_BASE_DELAY_MS,
    maxDelayMs: v.MAIL_QUEUE_MAX_DELAY_MS, pollMs: v.MAIL_QUEUE_POLL_MS,
    batchSize: v.MAIL_QUEUE_BATCH_SIZE, leaseMs: v.MAIL_QUEUE_LEASE_MS,
    ttlMs: v.MAIL_QUEUE_TTL_SECONDS * 1000, retentionMs: v.MAIL_QUEUE_RETENTION_SECONDS * 1000,
  };
}
export type EmailConfig = ReturnType<typeof readEmailConfig>;
