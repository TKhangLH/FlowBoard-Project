import { resolve } from 'node:path';
import type { DotenvConfigOptions, DotenvConfigOutput } from 'dotenv';
import { z } from 'zod';
import { readEmailConfig } from '../src/email/config.js';

// Mirror the private schema without changing production code. Synthetic parity
// tests and the authoritative validator below guard against future drift.
const positive = (fallback: number, max: number) =>
  z.coerce.number().int().positive().max(max).default(fallback);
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
};
type Field = keyof typeof fields;
type Values = z.infer<z.ZodObject<typeof fields>>;
type Code = 'MISSING' | 'EMPTY' | 'INVALID_FORMAT' | 'INVALID_ENUM'
  | 'INVALID_NUMBER_OR_RANGE' | 'INVALID_ORIGIN' | 'INVALID_KEY_FORMAT'
  | 'LOCAL_NOT_ALLOWED_IN_PRODUCTION' | 'INCOMPLETE_PAIR'
  | 'REQUIRED_FOR_NON_LOCAL' | 'REQUIRED_FOR_PORT_465'
  | 'EXCEEDS_MAX_DELAY' | 'BELOW_SMTP_TIMEOUT_MARGIN' | 'VALIDATOR_MISMATCH';
export type Diagnostic = { variable: Field | 'SMTP_CREDENTIALS' | 'EMAIL_CONFIG'; code: Code };

export function diagnoseEmailConfig(env: NodeJS.ProcessEnv): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const values: Partial<Values> = {};
  const valid = new Set<Field>();
  const add = (variable: Diagnostic['variable'], code: Code) => { issues.push({ variable, code }); };
  for (const name of Object.keys(fields) as Field[]) {
    const result = fields[name].safeParse(env[name]);
    if (result.success) {
      Object.assign(values, { [name]: result.data });
      valid.add(name);
      continue;
    }
    // Never inspect or print result.error, messages, input values or paths.
    let code: Code = 'INVALID_FORMAT';
    if (env[name] === undefined) code = 'MISSING';
    else if (env[name] === '' || (name === 'SMTP_HOST' && env[name]?.trim() === '')) code = 'EMPTY';
    else if (name === 'EMAIL_APP_URL') code = 'INVALID_ORIGIN';
    else if (name === 'EMAIL_PAYLOAD_KEY') code = 'INVALID_KEY_FORMAT';
    else if (['NODE_ENV', 'EMAIL_ENV', 'SMTP_SECURE'].includes(name)) code = 'INVALID_ENUM';
    else if (name === 'SMTP_PORT' || name === 'SMTP_TIMEOUT_MS' || name.startsWith('MAIL_QUEUE_')) {
      code = 'INVALID_NUMBER_OR_RANGE';
    }
    add(name, code);
  }

  const environmentValid = valid.has('NODE_ENV') && valid.has('EMAIL_ENV');
  const environment = values.EMAIL_ENV ?? (values.NODE_ENV === 'production' ? 'production' : 'local');
  if (environmentValid && values.NODE_ENV === 'production' && environment === 'local') {
    add('EMAIL_ENV', 'LOCAL_NOT_ALLOWED_IN_PRODUCTION');
  }
  if (valid.has('EMAIL_APP_URL')) {
    const url = new URL(values.EMAIL_APP_URL!);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password
      || url.search || url.hash || url.pathname !== '/'
      || (environmentValid && url.protocol !== 'https:' && !(environment === 'local' && loopback))) {
      add('EMAIL_APP_URL', 'INVALID_ORIGIN');
    }
  }
  // Match production truthiness, including empty strings (also reported above).
  if (!!env.SMTP_USER !== !!env.SMTP_PASS) add('SMTP_CREDENTIALS', 'INCOMPLETE_PAIR');
  if (environmentValid && environment !== 'local' && (!env.SMTP_USER || !env.SMTP_PASS)) {
    add('SMTP_CREDENTIALS', 'REQUIRED_FOR_NON_LOCAL');
  }
  if (valid.has('SMTP_PORT') && valid.has('SMTP_SECURE')
    && values.SMTP_PORT === 465 && values.SMTP_SECURE === 'false') {
    add('SMTP_SECURE', 'REQUIRED_FOR_PORT_465');
  }
  if (valid.has('MAIL_QUEUE_BASE_DELAY_MS') && valid.has('MAIL_QUEUE_MAX_DELAY_MS')
    && values.MAIL_QUEUE_BASE_DELAY_MS! > values.MAIL_QUEUE_MAX_DELAY_MS!) {
    add('MAIL_QUEUE_BASE_DELAY_MS', 'EXCEEDS_MAX_DELAY');
  }
  if (valid.has('MAIL_QUEUE_LEASE_MS') && valid.has('SMTP_TIMEOUT_MS')
    && values.MAIL_QUEUE_LEASE_MS! < values.SMTP_TIMEOUT_MS! + 5000) {
    add('MAIL_QUEUE_LEASE_MS', 'BELOW_SMTP_TIMEOUT_MARGIN');
  }
  if (valid.has('EMAIL_PAYLOAD_KEY')) {
    const key = Buffer.from(values.EMAIL_PAYLOAD_KEY!, 'base64');
    if (key.length !== 32 || key.toString('base64') !== values.EMAIL_PAYLOAD_KEY) {
      add('EMAIL_PAYLOAD_KEY', 'INVALID_KEY_FORMAT');
    }
  }
  if (issues.length === 0) {
    try { readEmailConfig(env); }
    catch { add('EMAIL_CONFIG', 'VALIDATOR_MISMATCH'); }
  }
  return issues;
}

type Loader = (options: DotenvConfigOptions) => DotenvConfigOutput;

// Dependencies are injected so tests never load private configuration. The CLI
// passes process.env itself: dotenv's environment-controlled options therefore
// behave exactly as in the entrypoint, including flags loaded by an earlier call.
export function runEmailDiagnostics(
  env: NodeJS.ProcessEnv, cwd: string, load: Loader, write: (line: string) => void,
): number {
  try {
    const localPath = resolve(cwd, '.env');
    const rootPath = resolve(cwd, '../../.env');
    // src/db/db.ts runs first through static imports, then index.ts runs these
    // same two loads again. Explicit quiet/debug prevent dotenv output leaks.
    for (const path of [localPath, rootPath, localPath, rootPath]) {
      const result = load({ path, processEnv: env, quiet: true, debug: false });
      // Missing files are ignored by index.ts too. Other read errors must not
      // produce a misleading OK; never print the error object or message.
      if (result.error && result.error.code !== 'ENOENT') {
        write('EMAIL_CONFIG: LOAD_FAILED');
        return 2;
      }
    }
    const issues = diagnoseEmailConfig(env);
    for (const { variable, code } of issues) write(`${variable}: ${code}`);
    // Success is deliberately silent: stdout contains only names of problems.
    return issues.length === 0 ? 0 : 1;
  } catch {
    write('EMAIL_CONFIG: DIAGNOSTIC_FAILED');
    return 2;
  }
}
