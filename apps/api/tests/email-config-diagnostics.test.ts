import { resolve } from 'node:path';
import { populate, type DotenvConfigOptions, type DotenvConfigOutput } from 'dotenv';
import { describe, expect, it, vi } from 'vitest';
import { readEmailConfig } from '../src/email/config.js';
import { diagnoseEmailConfig, runEmailDiagnostics } from '../scripts/email-config-diagnostics.js';
import '../scripts/diagnose-email-config.js';

// All inputs are synthetic. No dotenv.config(), filesystem reads, DB or SMTP.
const base = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'development', SMTP_HOST: 'smtp.example.invalid',
  MAIL_FROM: 'sender@example.invalid', EMAIL_APP_URL: 'http://localhost:5173',
  EMAIL_PAYLOAD_KEY: Buffer.alloc(32, 7).toString('base64'),
});
const numeric = {
  SMTP_PORT: 65535, SMTP_TIMEOUT_MS: 120000, MAIL_QUEUE_MAX_ATTEMPTS: 20,
  MAIL_QUEUE_BASE_DELAY_MS: 86400000, MAIL_QUEUE_MAX_DELAY_MS: 86400000,
  MAIL_QUEUE_POLL_MS: 60000, MAIL_QUEUE_BATCH_SIZE: 100, MAIL_QUEUE_LEASE_MS: 900000,
  MAIL_QUEUE_TTL_SECONDS: 604800, MAIL_QUEUE_RETENTION_SECONDS: 2592000,
};

describe('email diagnostic field validation and authoritative parity', () => {
  it('accepts defaults, ignores unrelated variables, and leaves input unchanged', () => {
    const env = { ...base(), UNTRUSTED_NAME: 'synthetic-private-sentinel' };
    const before = { ...env };
    expect(diagnoseEmailConfig(env)).toEqual([]);
    expect(env).toEqual(before);
  });

  it.each(['SMTP_HOST', 'MAIL_FROM', 'EMAIL_APP_URL', 'EMAIL_PAYLOAD_KEY'])(
    'reports missing required %s', (field) => {
      const env = base(); delete env[field];
      expect(diagnoseEmailConfig(env)).toContainEqual({ variable: field, code: 'MISSING' });
    });

  const fields = ['NODE_ENV', 'EMAIL_ENV', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASS',
    'SMTP_SECURE', 'MAIL_FROM', 'EMAIL_APP_URL', 'EMAIL_PAYLOAD_KEY', ...Object.keys(numeric)];
  it.each(fields)('handles empty, whitespace, malformed and absent %s like production', (field) => {
    for (const value of [undefined, '', ' ', 'bad\nsynthetic-secret', '0', 'true']) {
      const env = { ...base(), [field]: value };
      let accepted = true;
      try { readEmailConfig(env); } catch { accepted = false; }
      expect(diagnoseEmailConfig(env).length === 0).toBe(accepted);
    }
  });

  it.each(Object.entries(numeric))('checks numeric boundaries for %s', (field, max) => {
    for (const value of ['-1', '0', '1.5', 'NaN', 'Infinity', '1', String(max), String(max + 1)]) {
      const env = { ...base(), [field]: value };
      let accepted = true;
      try { readEmailConfig(env); } catch { accepted = false; }
      expect(diagnoseEmailConfig(env).length === 0).toBe(accepted);
    }
  });

  it.each([
    ['https://app.example.invalid', true], ['http://localhost:5173', true],
    ['http://127.0.0.1:5173', true], ['http://[::1]:5173', true],
    ['http://app.example.invalid', false], ['https://user:synthetic-password@app.example.invalid', false],
    ['https://app.example.invalid/path', false], ['https://app.example.invalid?q=secret', false],
    ['https://app.example.invalid/#secret', false], ['ftp://app.example.invalid', false],
    ['not-a-url', false],
  ])('checks URL contract for synthetic case %#', (url, accepted) => {
    const env = { ...base(), EMAIL_APP_URL: url };
    expect(diagnoseEmailConfig(env).length === 0).toBe(accepted);
    if (accepted) expect(() => readEmailConfig(env)).not.toThrow();
    else expect(() => readEmailConfig(env)).toThrow();
  });

  it.each([
    [{ NODE_ENV: 'production', EMAIL_ENV: 'local' }, 'EMAIL_ENV', 'LOCAL_NOT_ALLOWED_IN_PRODUCTION'],
    [{ SMTP_USER: 'synthetic-user' }, 'SMTP_CREDENTIALS', 'INCOMPLETE_PAIR'],
    [{ SMTP_PASS: 'synthetic-password' }, 'SMTP_CREDENTIALS', 'INCOMPLETE_PAIR'],
    [{ EMAIL_ENV: 'staging' }, 'SMTP_CREDENTIALS', 'REQUIRED_FOR_NON_LOCAL'],
    [{ SMTP_PORT: '465', SMTP_SECURE: 'false' }, 'SMTP_SECURE', 'REQUIRED_FOR_PORT_465'],
    [{ MAIL_QUEUE_BASE_DELAY_MS: '2000', MAIL_QUEUE_MAX_DELAY_MS: '1000' }, 'MAIL_QUEUE_BASE_DELAY_MS', 'EXCEEDS_MAX_DELAY'],
    [{ SMTP_TIMEOUT_MS: '15000', MAIL_QUEUE_LEASE_MS: '19999' }, 'MAIL_QUEUE_LEASE_MS', 'BELOW_SMTP_TIMEOUT_MARGIN'],
    [{ EMAIL_PAYLOAD_KEY: `${'A'.repeat(42)}B=` }, 'EMAIL_PAYLOAD_KEY', 'INVALID_KEY_FORMAT'],
  ] satisfies [NodeJS.ProcessEnv, string, string][])(
    'reports cross-field/canonical-key case %#', (overrides, variable, code) => {
      const env = { ...base(), ...overrides };
      expect(diagnoseEmailConfig(env)).toContainEqual({ variable, code });
      expect(() => readEmailConfig(env)).toThrow();
    });

  it.each(['staging', 'production'])('accepts valid %s settings and TLS defaults', (environment) => {
    for (const port of ['465', '587']) {
      const env = { ...base(), EMAIL_ENV: environment, SMTP_PORT: port,
        SMTP_USER: 'synthetic-user', SMTP_PASS: 'synthetic-password',
        EMAIL_APP_URL: 'https://app.example.invalid' };
      expect(diagnoseEmailConfig(env)).toEqual([]);
      expect(() => readEmailConfig(env)).not.toThrow();
    }
  });

  it('reports independent cross-field issues even when another field is invalid', () => {
    expect(diagnoseEmailConfig({ ...base(), SMTP_HOST: '', SMTP_PORT: '465', SMTP_SECURE: 'false' }))
      .toEqual([{ variable: 'SMTP_HOST', code: 'EMPTY' },
        { variable: 'SMTP_SECURE', code: 'REQUIRED_FOR_PORT_465' }]);
  });
});

describe('isolated loading order, safe output and exit codes', () => {
  const cwd = resolve('synthetic', 'apps', 'api');
  const local = resolve(cwd, '.env'); const root = resolve(cwd, '../../.env');
  function fakeLoader(files: Record<string, NodeJS.ProcessEnv>) {
    return vi.fn((options: DotenvConfigOptions): DotenvConfigOutput => {
      const env = options.processEnv!;
      const flag = env.DOTENV_OVERRIDE ?? env.DOTENV_CONFIG_OVERRIDE;
      const override = flag !== undefined && !['false', '0', 'no', 'off', ''].includes(flag.toLowerCase());
      populate(env, files[String(options.path)] ?? {}, { override, debug: false });
      return {};
    });
  }
  it('uses shell > local > root and repeats both loads exactly as entrypoint', () => {
    const env = { ...base() }; const write = vi.fn();
    const load = fakeLoader({ [local]: { SMTP_HOST: 'local.invalid', SMTP_PORT: '2525' },
      [root]: { SMTP_HOST: 'root.invalid', SMTP_PORT: '465', MAIL_QUEUE_POLL_MS: '2000' } });
    expect(runEmailDiagnostics(env, cwd, load, write)).toBe(0);
    expect(write).not.toHaveBeenCalled();
    expect(env.SMTP_HOST).toBe('smtp.example.invalid');
    expect(env.SMTP_PORT).toBe('2525');
    expect(env.MAIL_QUEUE_POLL_MS).toBe('2000');
    expect(load.mock.calls.map(([options]) => options.path)).toEqual([local, root, local, root]);
    for (const [options] of load.mock.calls) {
      expect(options).toEqual({ path: options.path, processEnv: env, quiet: true, debug: false });
      expect(options).not.toHaveProperty('override');
    }
  });
  it.each(['DOTENV_OVERRIDE', 'DOTENV_CONFIG_OVERRIDE'])(
    'preserves %s precedence, including flags introduced by an earlier load', (flag) => {
      const env = base(); const write = vi.fn();
      const load = fakeLoader({ [local]: { [flag]: 'true', SMTP_HOST: 'local.invalid' },
        [root]: { SMTP_HOST: 'root.invalid' } });
      expect(runEmailDiagnostics(env, cwd, load, write)).toBe(0);
      expect(env.SMTP_HOST).toBe('root.invalid');
      expect(write).not.toHaveBeenCalled();
    });
  it('prints only fixed variable/code pairs, even with hostile input and URL credentials', () => {
    const sentinel = 'synthetic-private-sentinel';
    const env = { ...base(), SMTP_HOST: `${sentinel}\nFAKE: LEAK`,
      EMAIL_APP_URL: `https://user:${sentinel}@app.example.invalid/path`,
      EMAIL_PAYLOAD_KEY: sentinel, SMTP_USER: sentinel, UNTRUSTED_NAME: sentinel };
    const write = vi.fn();
    expect(runEmailDiagnostics(env, cwd, () => ({}), write)).toBe(1);
    const lines = write.mock.calls.map(([line]) => line);
    expect(lines).toEqual(['SMTP_HOST: INVALID_FORMAT', 'EMAIL_PAYLOAD_KEY: INVALID_KEY_FORMAT',
      'EMAIL_APP_URL: INVALID_ORIGIN', 'SMTP_CREDENTIALS: INCOMPLETE_PAIR']);
    for (const line of lines) expect(line).toMatch(/^[A-Z][A-Z0-9_]*: [A-Z][A-Z0-9_]*$/);
    expect(lines.join('\n')).not.toContain(sentinel);
  });
  it('ignores absent files like entrypoint, without printing loader details', () => {
    const error = Object.assign(new Error('synthetic-private-sentinel'), { code: 'ENOENT' });
    const write = vi.fn(); const load = vi.fn(() => ({ error }));
    expect(runEmailDiagnostics(base(), cwd, load, write)).toBe(0);
    expect(load).toHaveBeenCalledTimes(4);
    expect(write).not.toHaveBeenCalled();
  });
  it('sanitizes read failures and thrown exceptions', () => {
    for (const shouldThrow of [false, true]) {
      const error = Object.assign(new Error('synthetic-private-sentinel'), { code: 'EACCES' });
      const write = vi.fn();
      const load = () => { if (shouldThrow) throw error; return { error }; };
      expect(runEmailDiagnostics(base(), cwd, load, write)).toBe(2);
      expect(write.mock.calls).toEqual([[`EMAIL_CONFIG: ${shouldThrow ? 'DIAGNOSTIC_FAILED' : 'LOAD_FAILED'}`]]);
    }
  });
});
