import { z } from 'zod';
import { readEmailConfig } from '../../src/email/config.js';

const positive = (fallback: number, max: number) =>
  z.coerce.number().int().positive().max(max).default(fallback);

// Standalone diagnostic mirror: production validation remains untouched.
// readEmailConfig is the final oracle, so validator drift cannot report OK.
const fields = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  EMAIL_ENV: z.enum(['local', 'staging', 'production']).optional(),
  SMTP_HOST: z.string().trim().min(1).max(253).regex(/^[a-zA-Z0-9.:-]+$/),
  SMTP_PORT: positive(1025, 65535),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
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
} as const;

type Field = keyof typeof fields;
const reportFields = [...Object.keys(fields), 'SMTP_CREDENTIALS', 'EMAIL_CONFIG', 'ENV_FILES'] as const;
const codes = [
  'OK', 'MISSING', 'EMPTY', 'INVALID_HOST', 'INVALID_EMAIL', 'INVALID_ORIGIN',
  'INVALID_BASE64_32_BYTES', 'INVALID_OPTION', 'INVALID_NUMBER', 'INVALID_FORMAT',
  'INCOMPLETE_PAIR', 'REQUIRED_OUTSIDE_LOCAL', 'LOCAL_FORBIDDEN_IN_PRODUCTION',
  'HTTP_REQUIRES_LOCAL_LOOPBACK', 'TLS_REQUIRED_FOR_465', 'BASE_DELAY_EXCEEDS_MAX',
  'LEASE_TOO_SHORT', 'VALIDATOR_MISMATCH', 'UNCLASSIFIED_INVALID',
  'READ_FAILED', 'WRONG_WORKING_DIRECTORY', 'DIAGNOSTIC_FAILED',
] as const;
type Code = typeof codes[number];
export type EmailDiagnostic = { field: Field | 'SMTP_CREDENTIALS' | 'EMAIL_CONFIG' | 'ENV_FILES'; code: Code };

function invalidCode(field: Field): Code {
  if (field === 'SMTP_HOST') return 'INVALID_HOST';
  if (field === 'MAIL_FROM') return 'INVALID_EMAIL';
  if (field === 'EMAIL_APP_URL') return 'INVALID_ORIGIN';
  if (field === 'EMAIL_PAYLOAD_KEY') return 'INVALID_BASE64_32_BYTES';
  if (field === 'NODE_ENV' || field === 'EMAIL_ENV' || field === 'SMTP_SECURE') return 'INVALID_OPTION';
  if (field === 'SMTP_PORT' || field === 'SMTP_TIMEOUT_MS' || field.startsWith('MAIL_QUEUE_')) return 'INVALID_NUMBER';
  return 'INVALID_FORMAT';
}

export function diagnoseEmailConfig(env: NodeJS.ProcessEnv): EmailDiagnostic[] {
  const issues: EmailDiagnostic[] = [];
  const parsed = new Map<Field, string | number | undefined>();
  const add = (field: EmailDiagnostic['field'], code: Code) => { issues.push({ field, code }); };

  for (const field of Object.keys(fields) as Field[]) {
    const value = env[field];
    const result = fields[field].safeParse(value);
    if (result.success) parsed.set(field, result.data);
    else add(field, value === undefined ? 'MISSING' : value === '' ? 'EMPTY' : invalidCode(field));
  }

  const environmentKnown = parsed.has('NODE_ENV') && parsed.has('EMAIL_ENV');
  const environment = parsed.get('EMAIL_ENV') ?? (parsed.get('NODE_ENV') === 'production' ? 'production' : 'local');
  const local = environment === 'local';
  if (environmentKnown && parsed.get('NODE_ENV') === 'production' && local) {
    add('EMAIL_ENV', 'LOCAL_FORBIDDEN_IN_PRODUCTION');
  }

  if (parsed.has('EMAIL_APP_URL')) {
    const url = new URL(parsed.get('EMAIL_APP_URL') as string);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash) {
      add('EMAIL_APP_URL', 'INVALID_ORIGIN');
    } else if (environmentKnown && url.protocol !== 'https:'
      && !(local && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
      add('EMAIL_APP_URL', 'HTTP_REQUIRES_LOCAL_LOOPBACK');
    }
  }

  if (parsed.has('SMTP_USER') && parsed.has('SMTP_PASS')) {
    const user = parsed.get('SMTP_USER');
    const pass = parsed.get('SMTP_PASS');
    if (!!user !== !!pass) add('SMTP_CREDENTIALS', 'INCOMPLETE_PAIR');
    else if (environmentKnown && !local && !user) add('SMTP_CREDENTIALS', 'REQUIRED_OUTSIDE_LOCAL');
  }

  if (parsed.has('SMTP_PORT') && parsed.has('SMTP_SECURE')) {
    const port = parsed.get('SMTP_PORT');
    const secure = parsed.get('SMTP_SECURE') === undefined ? port === 465 : parsed.get('SMTP_SECURE') === 'true';
    if (port === 465 && !secure) add('SMTP_SECURE', 'TLS_REQUIRED_FOR_465');
  }
  if (parsed.has('MAIL_QUEUE_BASE_DELAY_MS') && parsed.has('MAIL_QUEUE_MAX_DELAY_MS')
    && (parsed.get('MAIL_QUEUE_BASE_DELAY_MS') as number) > (parsed.get('MAIL_QUEUE_MAX_DELAY_MS') as number)) {
    add('MAIL_QUEUE_BASE_DELAY_MS', 'BASE_DELAY_EXCEEDS_MAX');
  }
  if (parsed.has('MAIL_QUEUE_LEASE_MS') && parsed.has('SMTP_TIMEOUT_MS')
    && (parsed.get('MAIL_QUEUE_LEASE_MS') as number) < (parsed.get('SMTP_TIMEOUT_MS') as number) + 5000) {
    add('MAIL_QUEUE_LEASE_MS', 'LEASE_TOO_SHORT');
  }
  if (parsed.has('EMAIL_PAYLOAD_KEY')) {
    const encoded = parsed.get('EMAIL_PAYLOAD_KEY') as string;
    const decoded = Buffer.from(encoded, 'base64');
    if (decoded.length !== 32 || decoded.toString('base64') !== encoded) {
      add('EMAIL_PAYLOAD_KEY', 'INVALID_BASE64_32_BYTES');
    }
  }

  let accepted = false;
  try { readEmailConfig(env); accepted = true; } catch { /* Never render production errors or values. */ }
  if (accepted && issues.length) return [{ field: 'EMAIL_CONFIG', code: 'VALIDATOR_MISMATCH' }];
  if (!accepted && !issues.length) return [{ field: 'EMAIL_CONFIG', code: 'UNCLASSIFIED_INVALID' }];
  return issues;
}

// Defense in depth: even malformed diagnostic objects cannot echo arbitrary input.
export function formatEmailDiagnostics(issues: readonly EmailDiagnostic[]): string {
  if (!issues.length) return 'EMAIL_CONFIG: OK\n';
  return issues.map(issue => reportFields.includes(issue.field) && codes.includes(issue.code)
    ? `${issue.field}: ${issue.code}\n` : 'EMAIL_CONFIG: DIAGNOSTIC_FAILED\n').join('');
}
