import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createWorkspaceRepository } from '../src/repository.js';
import { createBoardOperationsRepository } from '../src/authorization/operations.repository.js';
import { users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts, invitations, invitationAcceptances } from '../src/db/schema.js';
import { createInvitationService } from '../src/invitations/service.js';
import { createTokens } from '../src/tokens.js';
import { PayloadCipher, payloadContext } from '../src/email/crypto.js';
import { EmailWorker } from '../src/email/worker.js';
import { createEmailQueue } from '../src/email/queue.js';
import { createSmtpSender } from '../src/email/provider.js';
import { config, origin } from './helpers.js';
import { emailConfig } from './email.fixture.js';
import { requirePbi045Database } from './pbi045-disposable-guard.js';
import { createCurrentTable } from './invitation.ddl.fixture.js';

describe.skipIf(process.env.PBI045_ALLOW_DISPOSABLE !== 'true')('PBI-045 disposable PostgreSQL API', () => {
  let pool: pg.Pool; let app: FastifyInstance;
  const settings = config(); const mail = emailConfig();
  const ids = { admin: randomUUID(), member: randomUUID(), observer: randomUUID(), guest: randomUUID(), owner: randomUUID() };
  const access: Record<string, string> = {};
  const workspaceId = randomUUID(); const boardId = randomUUID();
  let logs = ''; const base = `/api/boards/${boardId}/invitations`;
  const wsBase = `/api/workspaces/${workspaceId}/invitations`;
  async function call(method: InjectOptions['method'], url: string, payload?: object, who = 'admin') {
    return app.inject({ method, url, ...(payload ? { payload } : {}), headers: {
      ...origin, ...(who ? { authorization: `Bearer ${access[who]}` } : {}),
    } });
  }
  const link = async (role = 'Observer', path = base) => {
    const r = await call('POST', `${path}/links`, { role }); expect(r.statusCode).toBe(201);
    return r.json().data as { id: string; inviteUrl: string; role: string };
  };
  const raw = (url: string) => new URL(url).searchParams.get('token')!;
  const accept = (token: string, who = 'guest') => call('POST', `/api/invitations/${token}/accept`, undefined, who);
  const emails = (list = ['guest@example.invalid']) => call('POST', `${base}/email`, { emails: list, role: 'Member' });
  async function emailToken(recipient?: string) {
    const job = (await pool.query(`SELECT id,job_type AS type,recipient,expires_at AS "expiresAt",idempotency_key AS "idempotencyKey",payload_ciphertext
      FROM email_jobs WHERE ($1::text IS NULL OR recipient=$1) ORDER BY created_at DESC LIMIT 1`, [recipient ?? null])).rows[0];
    return (new PayloadCipher(mail.payloadKey).decrypt(job.payload_ciphertext, payloadContext(job)) as { token: string }).token;
  }
  async function counts() {
    return (await pool.query(`SELECT (SELECT count(*)::int FROM invitations) AS invites, (SELECT count(*)::int FROM email_jobs) AS jobs`)).rows[0];
  }
  beforeAll(async () => {
    const guarded = requirePbi045Database(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, max: 10,
      options: '-c statement_timeout=10000 -c lock_timeout=5000' });
    expect((await pool.query('SELECT run_id FROM pbi045_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    expect((await pool.query("SHOW cluster_name")).rows[0].cluster_name).toBe(`flowboard_pbi045_${guarded.runId}`);
    for (const table of [users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts]) await createCurrentTable(pool, table);
    await pool.query(await readFile(new URL('../drizzle/0007_email_jobs.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../drizzle/0008_invitations.sql', import.meta.url), 'utf8'));
    app = await buildApp({ config: settings, repo: createRepository(pool),
      invitationService: createInvitationService(pool, mail), boardOperationsRepo: createBoardOperationsRepository(pool),
      workspaceRepo: createWorkspaceRepository(drizzle(pool)),
      passwords: { hash: async value => `synthetic:${value}`, verify: async (value, hash) => hash === `synthetic:${value}` },
      logger: true, logStream: { write(line) { logs += line; } } });
    await app.ready();
    for (const [who, id] of Object.entries(ids)) access[who] = (await createTokens(settings, () => new Date()).issue(id)).accessToken;
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE users, email_jobs CASCADE'); logs = '';
    for (const [who, id] of Object.entries(ids)) await drizzle(pool).insert(users).values({ id, fullName: who,
      email: `${who}@example.invalid`, passwordHash: 'synthetic:ValidPass1!' });
    await drizzle(pool).insert(workspaces).values({ id: workspaceId, name: 'Synthetic Workspace', slug: 'synthetic', ownerId: ids.owner });
    await drizzle(pool).insert(workspaceMembers).values([{ workspaceId, userId: ids.owner, role: 'OWNER' }, { workspaceId, userId: ids.admin, role: 'ADMIN' }]);
    await drizzle(pool).insert(boards).values({ id: boardId, workspaceId, name: 'Synthetic Board' });
    await drizzle(pool).insert(boardMembers).values(['admin', 'member', 'observer'].map(who => ({ boardId,
      userId: ids[who as keyof typeof ids], role: who === 'admin' ? 'Admin' : who === 'member' ? 'Member' : 'Observer' })));
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('additive migration matches Drizzle columns, check names and indexes', async () => {
    for (const table of [invitations, invitationAcceptances]) {
      const meta = getTableConfig(table);
      const actual = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [meta.name])).rows;
      expect(actual.map(r => r.column_name).sort()).toEqual(meta.columns.map(c => c.name).sort());
      const checks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid=$1::regclass AND contype='c'", [meta.name])).rows;
      expect(checks.map(r => r.conname).sort()).toEqual(meta.checks.map(c => c.name).sort());
      const indexes = (await pool.query('SELECT indexname FROM pg_indexes WHERE tablename=$1 AND indexname <> $2', [meta.name, `${meta.name}_pkey`])).rows;
      expect(indexes.map(r => r.indexname).sort()).toEqual(meta.indexes.map(i => i.config.name).sort());
      const fks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f'", [meta.name])).rows;
      expect(fks.map(r => r.conname).sort()).toEqual(meta.foreignKeys.map(fk => fk.getName()).sort());
    }
    expect((await pool.query('SELECT count(*)::int AS n FROM board_members')).rows[0].n).toBe(3);
  });

  it('BDD 1/11: email batch, dedupe, pending list, encrypted outbox and no token leak', async () => {
    const r = await emails([' GUEST@example.invalid ', 'guest@example.invalid', 'new@example.invalid']);
    expect(r.statusCode).toBe(201); expect(r.json().data).toHaveLength(2); expect(await counts()).toEqual({ invites: 2, jobs: 2 });
    const token = await emailToken();
    const list = await call('GET', base); expect(list.json().data).toHaveLength(2);
    expect(list.body + r.body + logs + JSON.stringify((await pool.query('SELECT * FROM invitations')).rows)).not.toContain(token);
    expect(JSON.stringify((await pool.query('SELECT * FROM email_jobs')).rows)).not.toContain(token);
  });
  it('BDD 2/10: unique reusable links, private preview, unauthenticated accept denied', async () => {
    const a = await link(); const b = await link(); expect(a.inviteUrl).not.toBe(b.inviteUrl);
    const token = raw(a.inviteUrl); const preview = await call('GET', `/api/invitations/${token}`, undefined, '');
    expect(preview.statusCode).toBe(200); expect(preview.json().data).toMatchObject({ name: 'Synthetic Board', role: 'Observer', requiresAuth: true });
    expect(preview.body).not.toMatch(/example.invalid|createdBy|userId|token/);
    expect(preview.headers['cache-control']).toBe('no-store'); expect(preview.headers['referrer-policy']).toBe('no-referrer');
    expect((await accept(token, '')).statusCode).toBe(401); expect((await accept(token)).statusCode).toBe(200);
    expect((await accept(token, 'owner')).statusCode).toBe(200); expect((await accept(token)).statusCode).toBe(200);
    expect((await pool.query('SELECT * FROM invitation_acceptances')).rows).toHaveLength(2);
    expect(logs).not.toContain(token);
  });
  it('BDD 3: registration then authenticated accept without bypassing existing auth', async () => {
    expect((await emails(['new@example.invalid'])).statusCode).toBe(201); const token = await emailToken();
    const registered = await call('POST', '/api/auth/register', { fullName: 'New Synthetic', email: 'new@example.invalid', password: 'ValidPass1!' }, '');
    expect(registered.statusCode).toBe(201); access.new = registered.json().data.accessToken;
    expect((await accept(token, 'new')).statusCode).toBe(200);
    expect((await pool.query('SELECT status FROM invitations')).rows[0].status).toBe('accepted');
  });
  it('BDD 4: login then accept email, bind recipient and prevent replay', async () => {
    await emails(); const token = await emailToken();
    expect((await accept(token, 'owner')).statusCode).toBe(403);
    const login = await call('POST', '/api/auth/login', { email: 'guest@example.invalid', password: 'ValidPass1!' }, '');
    expect(login.statusCode).toBe(200); access.guest = login.json().data.accessToken;
    const acceptedOnce = await accept(token); expect(acceptedOnce.statusCode).toBe(200);
    const acceptedAgain = await accept(token); expect(acceptedAgain.statusCode).toBe(200);
    expect(acceptedAgain.json().data).toEqual(acceptedOnce.json().data);
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [ids.guest])).rows[0].role).toBe('Member');
  });
  it('BDD 5/9: role update, revoke and safe invalid/expired token errors', async () => {
    const a = await link('Member'); const token = raw(a.inviteUrl);
    expect((await call('PATCH', `${base}/${a.id}`, { role: 'Observer' })).statusCode).toBe(200);
    expect((await call('GET', `/api/invitations/${token}`)).json().data.role).toBe('Observer');
    expect((await call('DELETE', `${base}/${a.id}`)).statusCode).toBe(200);
    for (const t of [token, 'bad-token']) {
      const result = await accept(t); expect(result.statusCode).toBe(410);
      expect(result.json().error.message).toBe('Liên kết mời không hợp lệ hoặc đã hết hạn.');
    }
    const b = await link(); await pool.query("UPDATE invitations SET expires_at=clock_timestamp(),created_at=clock_timestamp()-interval '1 day' WHERE id=$1", [b.id]);
    expect((await accept(raw(b.inviteUrl))).statusCode).toBe(410);
    expect((await call('GET', base)).json().data).toHaveLength(0);
  });
  it('BDD 6: reuse member deletion endpoint, revoke access, protect final Admin', async () => {
    expect((await call('DELETE', `/api/boards/${boardId}/members/${ids.member}`)).statusCode).toBe(200);
    expect((await call('GET', `/api/boards/${boardId}`, undefined, 'member')).statusCode).toBe(403);
    expect((await call('DELETE', `/api/boards/${boardId}/members/${ids.admin}`)).statusCode).toBe(403);
    expect((await call('PATCH', `/api/boards/${boardId}/members/${ids.admin}`, { role: 'Member' })).statusCode).toBe(403);
  });
  it.each(['member', 'observer', 'guest', 'owner'])('BDD 7: %s cannot manage Board invitations', async who => {
    const a = await link();
    for (const [method, path, data] of [['POST', `${base}/email`, { emails: ['x@example.invalid'], role: 'Member' }],
      ['POST', `${base}/links`, { role: 'Member' }], ['GET', base], ['PATCH', `${base}/${a.id}`, { role: 'Member' }], ['DELETE', `${base}/${a.id}`]] as const) {
      expect((await call(method, path, data, who)).statusCode).toBe(403);
    }
    expect((await call('DELETE', `/api/boards/${boardId}/members/${ids.observer}`, undefined, who)).statusCode).toBe(403);
    expect((await call('PATCH', `/api/boards/${boardId}/members/${ids.member}`, { role: 'Observer' }, who)).statusCode).toBe(403);
  });
  it('BDD 8/12: existing member rolls back the entire batch with precise message', async () => {
    const r = await emails(['new@example.invalid', 'member@example.invalid']); expect(r.statusCode).toBe(409);
    expect(r.json().error.message).toBe('Email này đã là thành viên của Board'); expect(await counts()).toEqual({ invites: 0, jobs: 0 });
    expect(r.json().error.details).toEqual({ email: 'member@example.invalid' });
  });
  it('serializes duplicate creation, acceptance, and permits re-invitation after expiry', async () => {
    const r = await Promise.all([emails(), emails()]); expect(r.map(x => x.statusCode).sort()).toEqual([201, 409]);
    expect(await counts()).toEqual({ invites: 1, jobs: 1 }); const token = await emailToken();
    expect((await Promise.all([accept(token), accept(token)])).map(x => x.statusCode).sort()).toEqual([200, 200]);
    await emails(['new@example.invalid']);
    await pool.query("UPDATE invitations SET expires_at=clock_timestamp(),created_at=clock_timestamp()-interval '1 day' WHERE status='pending'");
    expect((await emails(['new@example.invalid'])).statusCode).toBe(201);
  });
  it('revoke versus accept and role-change versus accept have serial outcomes', async () => {
    const a = await link(); const token = raw(a.inviteUrl);
    const [revoke, accepted] = await Promise.all([call('DELETE', `${base}/${a.id}`), accept(token)]);
    expect(revoke.statusCode).toBe(200); expect([200, 410]).toContain(accepted.statusCode);
    const n = (await pool.query('SELECT count(*)::int AS n FROM board_members WHERE user_id=$1', [ids.guest])).rows[0].n;
    expect(n).toBe(accepted.statusCode === 200 ? 1 : 0); expect((await accept(token, 'owner')).statusCode).toBe(410);
    const b = await link('Member');
    const [changed, joined] = await Promise.all([call('PATCH', `${base}/${b.id}`, { role: 'Observer' }), accept(raw(b.inviteUrl), 'owner')]);
    expect(changed.statusCode).toBe(200); expect(joined.statusCode).toBe(200);
    expect(['Member', 'Observer']).toContain(joined.json().data.role);
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [ids.owner])).rows[0].role).toBe(joined.json().data.role);
  });
  it('preserves existing role when a member accepts a link', async () => {
    const a = await link('Observer'); expect((await accept(raw(a.inviteUrl), 'admin')).json().data.role).toBe('Admin');
  });
  it('queue failure and failure after enqueue roll back both records', async () => {
    await pool.query("ALTER TABLE email_jobs ADD CONSTRAINT test_queue_failure CHECK (recipient <> 'guest@example.invalid')");
    try { expect((await emails()).statusCode).toBe(503); expect(await counts()).toEqual({ invites: 0, jobs: 0 }); }
    finally { await pool.query('ALTER TABLE email_jobs DROP CONSTRAINT test_queue_failure'); }
    await pool.query(`CREATE FUNCTION test_commit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic failure'; END $$;
      CREATE CONSTRAINT TRIGGER test_commit_failure AFTER INSERT ON invitations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_commit_failure()`);
    try { expect((await emails()).statusCode).toBe(503); expect(await counts()).toEqual({ invites: 0, jobs: 0 }); }
    finally { await pool.query('DROP TRIGGER test_commit_failure ON invitations; DROP FUNCTION test_commit_failure()'); }
  });
  it('Workspace roles, membership and scope separation follow existing policy', async () => {
    const a = await link('MEMBER', wsBase); expect((await accept(raw(a.inviteUrl))).statusCode).toBe(200);
    expect((await pool.query('SELECT role FROM workspace_members WHERE user_id=$1', [ids.guest])).rows[0].role).toBe('MEMBER');
    expect((await call('POST', `${wsBase}/links`, { role: 'Observer' })).statusCode).toBe(400);
    expect((await call('POST', `${wsBase}/links`, { role: 'MEMBER' }, 'member')).statusCode).toBe(403);
    expect((await call('PATCH', `${base}/${a.id}`, { role: 'Member' })).statusCode).toBe(404);
    expect((await call('DELETE', `/api/workspaces/${workspaceId}/members/${ids.guest}`, undefined, 'owner')).statusCode).toBe(200);
    expect((await call('DELETE', `/api/workspaces/${workspaceId}/members/${ids.owner}`, undefined, 'owner')).statusCode).toBe(400);
  });
  it('Workspace email batches use the existing MEMBER role and encrypted template metadata', async () => {
    const r = await call('POST', `${wsBase}/email`, { emails: ['guest@example.invalid', 'new@example.invalid'], role: 'MEMBER' });
    expect(r.statusCode).toBe(201); expect(await counts()).toEqual({ invites: 2, jobs: 2 });
    const token = await emailToken('guest@example.invalid'); expect((await call('GET', `/api/invitations/${token}`)).json().data.scopeType).toBe('workspace');
    const accepted = await accept(token); expect(accepted.statusCode).toBe(200);
    expect(accepted.json().data.role).toBe('MEMBER');
    const job = (await pool.query(`SELECT id,job_type AS type,recipient,expires_at AS "expiresAt",payload_ciphertext FROM email_jobs LIMIT 1`)).rows[0];
    expect(new PayloadCipher(mail.payloadKey).decrypt(job.payload_ciphertext, payloadContext(job)))
      .toMatchObject({ scopeType: 'workspace', role: 'MEMBER', boardName: 'Synthetic Workspace' });
  });
  it('removed Admin cannot reuse a valid session to manage invitations', async () => {
    const a = await link(); await pool.query('DELETE FROM board_members WHERE user_id=$1', [ids.admin]);
    expect((await call('POST', `${base}/links`, { role: 'Member' })).statusCode).toBe(403);
    expect((await call('DELETE', `${base}/${a.id}`)).statusCode).toBe(403);
  });
  it('home lists Board-only guests without granting Workspace membership', async () => {
    await pool.query('INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,$3)', [boardId, ids.guest, 'Observer']);
    const response = await call('GET', '/api/workspaces', undefined, 'guest');
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ memberWorkspaces: [], guestWorkspaces: [{ id: workspaceId, name: 'Synthetic Workspace', boards: [{ id: boardId, name: 'Synthetic Board', role: 'Observer' }] }] });
    expect((await pool.query('SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2', [workspaceId, ids.guest])).rows).toHaveLength(0);
  });
  it('home keeps member Workspaces separate from guest Workspaces for users with both', async () => {
    const guestWorkspaceId = randomUUID(); const guestBoardId = randomUUID();
    await pool.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3)', [workspaceId, ids.guest, 'MEMBER']);
    await pool.query('INSERT INTO workspaces(id,name,slug,owner_id) VALUES($1,$2,$3,$4)', [guestWorkspaceId, 'Guest Scope', `guest-${guestWorkspaceId}`, ids.owner]);
    await pool.query('INSERT INTO boards(id,workspace_id,name) VALUES($1,$2,$3)', [guestBoardId, guestWorkspaceId, 'Shared Board']);
    await pool.query('INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,$3)', [guestBoardId, ids.guest, 'Member']);
    const response = await call('GET', '/api/workspaces', undefined, 'guest');
    expect(response.json().data.memberWorkspaces.map((item: { id: string }) => item.id)).toContain(workspaceId);
    expect(response.json().data.guestWorkspaces).toEqual([{ id: guestWorkspaceId, name: 'Guest Scope', boards: [{ id: guestBoardId, name: 'Shared Board', role: 'Member' }] }]);
  });
  it('workspace guest details are returned only to Owner/Admin', async () => {
    await pool.query('INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,$3)', [boardId, ids.guest, 'Observer']);
    await pool.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3)', [workspaceId, ids.member, 'MEMBER']);
    const adminResponse = await call('GET', `/api/workspaces/${workspaceId}/members`, undefined, 'admin');
    expect(adminResponse.json().data.guests).toEqual([{ id: ids.guest, fullName: 'guest', boards: [{ id: boardId, name: 'Synthetic Board', role: 'Observer' }] }]);
    const memberResponse = await call('GET', `/api/workspaces/${workspaceId}/members`, undefined, 'member');
    expect(memberResponse.json().data.guests).toEqual([]);
  });
  it('validates input, requires auth, hides tokens on DB failures and responses', async () => {
    for (const data of [{ emails: [], role: 'Member' }, { emails: ['bad'], role: 'Member' }, { emails: ['x@example.invalid'], role: 'Admin' },
      { emails: ['x@example.invalid'], role: 'Member', boardId: randomUUID() }]) expect((await call('POST', `${base}/email`, data)).statusCode).toBe(400);
    expect((await call('GET', base, undefined, '')).statusCode).toBe(401);
    expect((await call('GET', '/api/boards/not-uuid/invitations')).statusCode).toBe(400);
  });
  it.skipIf(process.env.PBI045_MAILPIT !== 'true')('BDD 1 SMTP: sends actual invitation through PBI-041 to local Mailpit', async () => {
    const recipient = `pbi045-${randomUUID()}@example.invalid`;
    expect((await emails([recipient])).statusCode).toBe(201); const token = await emailToken();
    const provider = createSmtpSender(mail);
    const worker = new EmailWorker(createEmailQueue(pool, mail), provider, mail);
    try { await worker.runOnce(); } finally { await worker.stop(); }
    expect((await pool.query('SELECT status,last_error_code FROM email_jobs')).rows[0]).toEqual({ status: 'sent', last_error_code: null });
    const list = await fetch(`http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:${recipient}`)}`,
      { signal: AbortSignal.timeout(5000) }).then(r => r.json()) as { messages: { ID: string }[] };
    expect(list.messages).toHaveLength(1);
    let found = false;
    for (const entry of list.messages) {
      const message = await fetch(`http://127.0.0.1:8025/api/v1/message/${entry.ID}`, { signal: AbortSignal.timeout(5000) })
        .then(r => r.json()) as { Text: string; HTML: string; To: { Address: string }[] };
      expect(message.To.map(to => to.Address)).toEqual([recipient]);
      if (message.Text.includes(token)) { expect(message.Text).toContain('Synthetic Board'); expect(message.Text).toContain('Member'); expect(message.HTML).toContain('Chấp nhận lời mời'); found = true; }
    }
    expect(found).toBe(true);
  });
});
