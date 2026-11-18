import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createPasswords } from '../src/password.js';
import { createPasswordResetRepository } from '../src/password-reset/repository.js';
import { PayloadCipher, payloadContext } from '../src/email/crypto.js';
import { digest } from '../src/tokens.js';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { passwordResetTokens, passwordResetLimits } from '../src/db/schema.js';
import { cleanupPasswordReset } from '../src/password-reset/cleanup.js';
import { createEmailQueue } from '../src/email/queue.js';
import { createSmtpSender } from '../src/email/provider.js';
import { EmailWorker } from '../src/email/worker.js';
import { requirePbi042Database } from './pbi042-disposable-guard.js';
import { config, origin } from './helpers.js';
import { emailConfig } from './email.fixture.js';

// Never use a shared database or dotenv; this suite requires the dedicated launcher.
describe.skipIf(process.env.PBI042_ALLOW_DISPOSABLE !== 'true')('PBI-042 real PostgreSQL', () => {
  let pool: pg.Pool;
  let app: FastifyInstance;
  let passwords: Awaited<ReturnType<typeof createPasswords>>;
  let repo: ReturnType<typeof createPasswordResetRepository>;
  let id: string;
  let hash: string;
  const settings = config();
  const mail = emailConfig({ SMTP_HOST: '127.0.0.1' });
  const oldPassword = `SyntheticOld${randomUUID()}!`;
  const newPassword = `SyntheticNew${randomUUID()}!`;
  const email = 'pbi042@example.invalid';
  const post = (path: string, payload: Record<string, string>) => app.inject({ method: 'POST', url: path, headers: origin, payload });
  const forgot = (value = email) => post('/api/auth/forgot-password', { email: value });
  const reset = (token: string, password = newPassword, confirmPassword = password) => post('/api/auth/reset-password', { token, password, confirmPassword });
  async function latestToken() {
    const row = (await pool.query(`SELECT id, job_type AS type, recipient, expires_at AS "expiresAt", payload_ciphertext
      FROM email_jobs ORDER BY created_at DESC, id DESC LIMIT 1`)).rows[0];
    return (new PayloadCipher(mail.payloadKey).decrypt(row.payload_ciphertext, payloadContext(row)) as { token: string }).token;
  }
  beforeAll(async () => {
    const guarded = requirePbi042Database(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, max: 8,
      options: '-c statement_timeout=10000 -c lock_timeout=5000' });
    expect((await pool.query('SELECT run_id FROM pbi042_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    expect((await pool.query("SELECT current_setting('cluster_name') AS cluster")).rows[0].cluster).toBe(`flowboard_pbi042_${guarded.runId}`);
    for (const file of ['0000_lush_nick_fury.sql', '0001_old_the_spike.sql', '0007_email_jobs.sql']) {
      await pool.query(await readFile(new URL(`../drizzle/${file}`, import.meta.url), 'utf8'));
    }
    passwords = await createPasswords(settings.argon2); hash = await passwords.hash(oldPassword);
    // Real additive upgrade with a pre-existing user, password hash, lock and refresh session.
    id = randomUUID();
    await pool.query(`INSERT INTO users (id,full_name,email,password_hash,failed_login_count) VALUES ($1,'Synthetic',$2,$3,4)`, [id, email, hash]);
    await pool.query(`INSERT INTO refresh_tokens (id,user_id,family_id,token_hash,created_at,expires_at)
      VALUES ($1,$2,$3,$4,now(),now()+interval '1 day')`, [randomUUID(), id, randomUUID(), digest(randomUUID())]);
    const client = await pool.connect();
    try { await client.query('BEGIN'); await client.query(await readFile(new URL('../drizzle/0008_password_reset.sql', import.meta.url), 'utf8')); await client.query('COMMIT'); }
    catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
    expect((await pool.query('SELECT password_hash,failed_login_count,auth_version FROM users WHERE id=$1', [id])).rows[0])
      .toEqual({ password_hash: hash, failed_login_count: 4, auth_version: 0 });
    expect((await pool.query('SELECT count(*)::int AS n FROM refresh_tokens')).rows[0].n).toBe(1);
    repo = createPasswordResetRepository(pool, mail);
    app = await buildApp({ config: settings, repo: createRepository(pool), passwordResetRepo: repo, passwords });
    app.get('/api/reset-test-protected', { preHandler: app.authenticate }, async () => ({ ok: true }));
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE password_reset_tokens, password_reset_limits, email_jobs, refresh_tokens, login_attempts');
    await pool.query('DELETE FROM users'); id = randomUUID();
    await pool.query(`INSERT INTO users (id,full_name,email,password_hash,email_verified_at) VALUES ($1,'Synthetic',$2,$3,now())`, [id, email, hash]);
  });
  afterAll(async () => { try { await app?.close(); } finally { await pool?.end(); } });

  it('migration matches Drizzle columns, checks and indexes, including one active token per user', async () => {
    for (const table of [passwordResetTokens, passwordResetLimits]) {
      const meta = getTableConfig(table);
      const columns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [meta.name])).rows;
      expect(columns.map(r => r.column_name).sort()).toEqual(meta.columns.map(c => c.name).sort());
      const checks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid=$1::regclass AND contype='c'", [meta.name])).rows;
      expect(checks.map(r => r.conname).sort()).toEqual(meta.checks.map(c => c.name).sort());
      const foreignKeys = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f'", [meta.name])).rows;
      expect(foreignKeys.map(r => r.conname).sort()).toEqual(meta.foreignKeys.map(fk => fk.getName()).sort());
      const indexes = (await pool.query('SELECT indexname FROM pg_indexes WHERE tablename=$1 AND indexname <> $2', [meta.name, `${meta.name}_pkey`])).rows;
      expect(indexes.map(r => r.indexname).sort()).toEqual(meta.indexes.map(i => i.config.name).sort());
    }
    await forgot();
    await expect(pool.query(`INSERT INTO password_reset_tokens (user_id,token_hash,created_at,expires_at)
      VALUES ($1,$2,now(),now()+interval '20 minutes')`, [id, digest(randomUUID())])).rejects.toMatchObject({ code: '23505' });
  });

  it('BDD 1/2: same body and headers; only eligible accounts create a hashed token and encrypted email', async () => {
    const known = await forgot(); const absent = await forgot('absent@example.invalid');
    expect(known.statusCode).toBe(200); expect(absent.statusCode).toBe(200); expect(known.body).toBe(absent.body);
    for (const header of ['cache-control', 'content-type', 'content-length', 'access-control-allow-origin', 'retry-after', 'set-cookie']) expect(known.headers[header]).toEqual(absent.headers[header]);
    const token = await latestToken();
    const rows = (await pool.query('SELECT * FROM password_reset_tokens')).rows;
    expect(rows).toHaveLength(1); expect(rows[0].token_hash).toBe(digest(token));
    expect(rows[0].expires_at - rows[0].created_at).toBe(1200000);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect((await pool.query('SELECT payload_ciphertext FROM email_jobs')).rows[0].payload_ciphertext).not.toContain(token);
  });
  it.each(['unverified', 'no-password'])('does not send for %s accounts', async kind => {
    await pool.query(kind === 'unverified' ? 'UPDATE users SET email_verified_at=NULL' : 'UPDATE users SET password_hash=NULL');
    expect((await forgot()).statusCode).toBe(200);
    expect((await pool.query('SELECT count(*)::int AS n FROM password_reset_tokens')).rows[0].n).toBe(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM email_jobs')).rows[0].n).toBe(0);
  });
  it('BDD 3: Argon2id, revoke all families/access/reset tokens; preserve account lock and failures', async () => {
    const login = await post('/api/auth/login', { email, password: oldPassword });
    const second = await post('/api/auth/login', { email, password: oldPassword });
    expect(login.statusCode).toBe(200); expect(second.statusCode).toBe(200);
    const access = login.json().data.accessToken;
    const cookie = `refresh_token=${login.cookies[0].value}`;
    await forgot(); const token = await latestToken();
    await pool.query("UPDATE users SET failed_login_count=6, locked_until=now()+interval '15 minutes'");
    const result = await reset(token); expect(result.statusCode).toBe(200);
    expect(result.json().data).toBeNull(); expect(result.body).not.toContain('accessToken');
    const user = (await pool.query('SELECT * FROM users')).rows[0];
    expect(user.password_hash).toMatch(/^\$argon2id\$/); expect(await passwords.verify(newPassword, user.password_hash)).toBe(true);
    expect(await passwords.verify(oldPassword, user.password_hash)).toBe(false);
    expect(user.auth_version).toBe(1); expect(user.failed_login_count).toBe(6); expect(user.locked_until).not.toBeNull();
    expect((await pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL')).rows[0].n).toBe(0);
    expect((await app.inject({ url: '/api/reset-test-protected', headers: { authorization: `Bearer ${access}` } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/auth/refresh', headers: { ...origin, cookie } })).statusCode).toBe(401);
  });
  it('BDD 4/5/6: expired, used and invalid tokens share the same error', async () => {
    await forgot(); const token = await latestToken();
    await pool.query("UPDATE password_reset_tokens SET created_at=now()-interval '30 minutes',expires_at=now()-interval '1 second'");
    const expired = await reset(token);
    await pool.query("UPDATE password_reset_tokens SET expires_at=now()+interval '1 minute',used_at=now()");
    const used = await reset(token); const invalid = await reset('invalid_token');
    expect([expired.statusCode, used.statusCode, invalid.statusCode]).toEqual([400, 400, 400]);
    expect(expired.body).toBe(used.body); expect(used.body).toBe(invalid.body);
    expect(invalid.json().error.message).toBe('Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ');
    expect((await pool.query('SELECT password_hash FROM users')).rows[0].password_hash).toBe(hash);
  });
  it('BDD 7/8: weak password or mismatched confirmation never consumes the token', async () => {
    await forgot(); const token = await latestToken();
    expect((await reset(token, 'weak')).statusCode).toBe(400);
    const mismatch = await reset(token, newPassword, `${newPassword}other`);
    expect(mismatch.statusCode).toBe(400); expect(mismatch.json().error.message).toBe('Mật khẩu không khớp');
    expect((await pool.query('SELECT used_at FROM password_reset_tokens')).rows[0].used_at).toBeNull();
    expect((await reset(token)).statusCode).toBe(200);
  });
  it('BDD 9: quota normalized, atomic over multiple connections, and independent of user existence', async () => {
    for (const value of ['  PBI042@EXAMPLE.INVALID ', 'missing@example.invalid']) {
      const results = await Promise.all(Array.from({ length: 8 }, () => forgot(value)));
      expect(results.filter(r => r.statusCode === 200)).toHaveLength(3);
      expect(results.filter(r => r.statusCode === 429)).toHaveLength(5);
      const denied = results.find(r => r.statusCode === 429)!;
      expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
      expect(denied.json().error.message).toBe('Quá nhiều yêu cầu. Vui lòng thử lại sau.');
    }
    await pool.query("UPDATE password_reset_limits SET window_started_at=now()-interval '16 minutes'");
    expect((await forgot()).statusCode).toBe(200);
  });
  it('two concurrent resets have exactly one winner', async () => {
    await forgot(); const token = await latestToken();
    const results = await Promise.all([reset(token), reset(token)]);
    expect(results.map(r => r.statusCode).sort()).toEqual([200, 400]);
    expect((await pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(1);
  });
  it('two concurrent forgot requests leave one active token and invalidate the previous link', async () => {
    const results = await Promise.all([forgot(), forgot()]);
    expect(results.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await pool.query('SELECT count(*)::int AS n FROM password_reset_tokens WHERE used_at IS NULL AND revoked_at IS NULL')).rows[0].n).toBe(1);
    const revoked = (await pool.query('SELECT token_hash FROM password_reset_tokens WHERE revoked_at IS NOT NULL')).rows[0];
    expect(await repo.find(revoked.token_hash)).toMatchObject({ revokedAt: expect.any(Date) });
  });
  it('enqueue failure rolls back replacement and token creation while retaining quota', async () => {
    await forgot();
    await pool.query(`CREATE FUNCTION pbi042_reject_email() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$`);
    await pool.query('CREATE TRIGGER pbi042_reject_email BEFORE INSERT ON email_jobs FOR EACH ROW EXECUTE FUNCTION pbi042_reject_email()');
    try {
      expect((await forgot()).statusCode).toBe(200);
      expect((await pool.query('SELECT count(*)::int AS n FROM password_reset_tokens WHERE revoked_at IS NULL')).rows[0].n).toBe(1);
      expect((await pool.query('SELECT count(*)::int AS n FROM password_reset_tokens')).rows[0].n).toBe(1);
      expect((await pool.query('SELECT request_count FROM password_reset_limits')).rows[0].request_count).toBe(2);
    } finally { await pool.query('DROP TRIGGER pbi042_reject_email ON email_jobs'); await pool.query('DROP FUNCTION pbi042_reject_email()'); }
  });
  it('reset failure rolls back password, version, consume and revocation together', async () => {
    await forgot(); const token = await latestToken();
    await pool.query(`CREATE FUNCTION pbi042_reject_revoke() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$`);
    await pool.query('CREATE TRIGGER pbi042_reject_revoke BEFORE UPDATE ON password_reset_tokens FOR EACH ROW EXECUTE FUNCTION pbi042_reject_revoke()');
    try {
      expect((await reset(token)).statusCode).toBe(503);
      expect((await pool.query('SELECT password_hash,auth_version FROM users')).rows[0]).toEqual({ password_hash: hash, auth_version: 0 });
      expect((await pool.query('SELECT used_at FROM password_reset_tokens')).rows[0].used_at).toBeNull();
    } finally { await pool.query('DROP TRIGGER pbi042_reject_revoke ON password_reset_tokens'); await pool.query('DROP FUNCTION pbi042_reject_revoke()'); }
    expect((await reset(token)).statusCode).toBe(200);
  });
  it('refresh racing reset leaves no usable old session; new login carries the incremented version', async () => {
    const login = await post('/api/auth/login', { email, password: oldPassword });
    await forgot(); const token = await latestToken();
    const [done, refreshed] = await Promise.all([reset(token), app.inject({ method: 'POST', url: '/api/auth/refresh',
      headers: { ...origin, cookie: `refresh_token=${login.cookies[0].value}` } })]);
    expect(done.statusCode).toBe(200); expect([200, 401]).toContain(refreshed.statusCode);
    expect((await pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL')).rows[0].n).toBe(0);
    if (refreshed.statusCode === 200) {
      expect((await app.inject({ url: '/api/reset-test-protected', headers: { authorization: `Bearer ${refreshed.json().data.accessToken}` } })).statusCode).toBe(401);
    }
    const next = await post('/api/auth/login', { email, password: newPassword });
    expect(next.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/reset-test-protected', headers: { authorization: `Bearer ${next.json().data.accessToken}` } })).statusCode).toBe(200);
  });
  it('login racing reset cannot leave an old-password session usable', async () => {
    await forgot(); const token = await latestToken();
    const [done, login] = await Promise.all([reset(token), post('/api/auth/login', { email, password: oldPassword })]);
    expect(done.statusCode).toBe(200); expect([200, 401]).toContain(login.statusCode);
    if (login.statusCode === 200) {
      expect((await app.inject({ url: '/api/reset-test-protected', headers: { authorization: `Bearer ${login.json().data.accessToken}` } })).statusCode).toBe(401);
    }
    expect((await pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL')).rows[0].n).toBe(0);
  });
  it('refresh revocation failure rolls back password, consume and version', async () => {
    await post('/api/auth/login', { email, password: oldPassword });
    await forgot(); const token = await latestToken();
    await pool.query(`CREATE FUNCTION pbi042_reject_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$`);
    await pool.query('CREATE TRIGGER pbi042_reject_refresh BEFORE UPDATE ON refresh_tokens FOR EACH ROW EXECUTE FUNCTION pbi042_reject_refresh()');
    try {
      expect((await reset(token)).statusCode).toBe(503);
      expect((await pool.query('SELECT password_hash,auth_version FROM users')).rows[0]).toEqual({ password_hash: hash, auth_version: 0 });
      expect((await pool.query('SELECT used_at FROM password_reset_tokens')).rows[0].used_at).toBeNull();
      expect((await pool.query('SELECT revoked_at FROM refresh_tokens')).rows[0].revoked_at).toBeNull();
    } finally { await pool.query('DROP TRIGGER pbi042_reject_refresh ON refresh_tokens'); await pool.query('DROP FUNCTION pbi042_reject_refresh()'); }
    expect((await reset(token)).statusCode).toBe(200);
  });
  it('rechecks expiry after lock acquisition without changing password', async () => {
    await forgot(); const token = await latestToken();
    const record = await repo.find(digest(token));
    expect(await repo.reset(digest(token), id, hash, () => record!.expiresAt)).toBe(false);
    expect((await pool.query('SELECT used_at FROM password_reset_tokens')).rows[0].used_at).toBeNull();
  });
  it('bounded cleanup retains recent rows and skips a token locked by another connection', async () => {
    await forgot();
    await pool.query("UPDATE password_reset_tokens SET created_at=now()-interval '9 days',expires_at=now()-interval '8 days'");
    await pool.query("UPDATE password_reset_limits SET window_started_at=now()-interval '2 days'");
    const client = await pool.connect();
    try {
      await client.query('BEGIN'); await client.query('SELECT id FROM password_reset_tokens FOR UPDATE');
      expect(await cleanupPasswordReset(pool, new Date())).toEqual({ tokens: 0, limits: 1 });
    } finally { await client.query('ROLLBACK'); client.release(); }
    expect(await cleanupPasswordReset(pool, new Date())).toEqual({ tokens: 1, limits: 0 });
    await pool.query('DELETE FROM password_reset_limits'); await forgot();
    expect(await cleanupPasswordReset(pool, new Date())).toEqual({ tokens: 0, limits: 0 });
  });
  it.skipIf(process.env.PBI042_MAILPIT !== 'true')('real forgot → durable queue → SMTP → Mailpit → reset → login', async () => {
    const recipient = `pbi042-${randomUUID()}@example.invalid`;
    await pool.query('UPDATE users SET email=$1', [recipient]);
    expect((await forgot(recipient)).statusCode).toBe(200);
    const worker = new EmailWorker(createEmailQueue(pool, mail), createSmtpSender(mail), mail);
    try { await worker.runOnce(); } finally { await worker.stop(); }
    expect((await pool.query('SELECT status,payload_ciphertext FROM email_jobs')).rows[0]).toEqual({ status: 'sent', payload_ciphertext: null });
    const base = 'http://127.0.0.1:8025/api/v1';
    const search = await fetch(`${base}/search?query=${encodeURIComponent(`to:${recipient}`)}`, { signal: AbortSignal.timeout(5000) });
    expect(search.status).toBe(200);
    const matches = (await search.json()).messages; expect(matches).toHaveLength(1);
    const response = await fetch(`${base}/message/${encodeURIComponent(matches[0].ID)}`, { signal: AbortSignal.timeout(5000) });
    const message = await response.json();
    expect(message.To.map((to: { Address: string }) => to.Address)).toEqual([recipient]);
    expect(message.Subject).toBe('Đặt lại mật khẩu FlowBoard');
    const link = new URL(message.HTML.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&'));
    expect(link.origin).toBe(mail.appUrl); expect(link.pathname).toBe('/reset-password');
    expect((await reset(link.searchParams.get('token')!)).statusCode).toBe(200);
    expect((await post('/api/auth/login', { email: recipient, password: newPassword })).statusCode).toBe(200);
  });
});
