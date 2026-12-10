import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createAttachmentRepository } from '../src/attachments/repository.js';
import { createAttachmentService } from '../src/attachments/service.js';
import { users, workspaces, boards, boardMembers, lists } from '../src/db/schema.js';
import { createTokens } from '../src/tokens.js';
import { cardListQuerySchema, createCardListReader } from '../src/cards/card-list.js';
import { config, origin } from './helpers.js';
import { requirePbi046Database } from './pbi046-disposable-guard.js';
import { createCurrentTable } from './invitation.ddl.fixture.js';

describe.skipIf(process.env.PBI046_ALLOW_DISPOSABLE !== 'true')('PBI-046 isolated PostgreSQL HTTP and migration', () => {
  let pool: pg.Pool, app: FastifyInstance;
  let service: ReturnType<typeof createAttachmentService>;
  const settings = config();
  const ids = { admin: randomUUID(), member: randomUUID(), observer: randomUUID(), guest: randomUUID() };
  const tokens: Record<string, string> = {};
  const workspace = randomUUID(), board = randomUUID(), list = randomUUID(), card = randomUUID(), other = randomUUID();
  const base = `/api/cards/${card}`;
  const storage = {
    put: vi.fn(async () => {}), delete: vi.fn(async () => {}),
    getSignedUrl: vi.fn(async () => 'https://storage.example.invalid/signed-synthetic'),
  };
  const pdf = Buffer.from('%PDF-1.7\n%%EOF'), png = Buffer.from('89504e470d0a1a0a', 'hex');
  const jpg = Buffer.from('ffd8ffe0', 'hex');
  async function call(method: InjectOptions['method'], path: string, payload?: object | Buffer, who = 'member', headers = {}) {
    return app.inject({ method, url: path, payload, headers: { ...origin,
      ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}), ...headers } });
  }
  function multipart(filename: string, mime: string, bytes: Buffer, count = 1) {
    const chunks = Array.from({ length: count }, () => Buffer.concat([Buffer.from(`--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`), bytes, Buffer.from('\r\n')]));
    return Buffer.concat([...chunks, Buffer.from('--test-boundary--\r\n')]);
  }
  const upload = (filename = 'design_spec.pdf', mime = 'application/pdf', bytes = pdf, who = 'member', count = 1) =>
    call('POST', `${base}/attachments`, multipart(filename, mime, bytes, count), who, { 'content-type': 'multipart/form-data; boundary=test-boundary' });
  async function attach(filename = 'design_spec.pdf', mime = 'application/pdf', bytes = pdf) {
    const result = await upload(filename, mime, bytes); expect(result.statusCode).toBe(201); return result.json().data;
  }
  const rows = async (table: string) => (await pool.query(`SELECT * FROM ${table}`)).rows;
  beforeAll(async () => {
    const guard = requirePbi046Database(process.env);
    pool = new pg.Pool({ connectionString: guard.connectionString, ssl: false, max: 10,
      options: '-c statement_timeout=15000 -c lock_timeout=5000' });
    expect((await pool.query('SELECT run_id FROM pbi046_disposable_marker')).rows).toEqual([{ run_id: guard.runId }]);
    expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi046_${guard.runId}`);
    await createCurrentTable(pool, users);
    await pool.query(await readFile(new URL('../drizzle/0002_workspace.sql', import.meta.url), 'utf8'));
    // Actual historical card/activity DDL, not new Drizzle schema, models an existing database.
    const historical = await readFile(new URL('../drizzle/0003_board_children_schema.sql', import.meta.url), 'utf8');
    await pool.query(historical);
    await pool.query(await readFile(new URL('../drizzle/0004_card_due_date.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../drizzle/0005_gigantic_bucky.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../drizzle/0006_views_schema_and_indexes.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../drizzle/0009_board_archive.sql', import.meta.url), 'utf8'));
    const migration = await readFile(new URL('../drizzle/0014_card_attachments.sql', import.meta.url), 'utf8');
    // Synthetic pre-existing data must survive the additive upgrade without backfill.
    await pool.query('INSERT INTO users(id,full_name,email) VALUES($1,\'Existing synthetic\',\'existing@example.invalid\')', [ids.admin]);
    await pool.query('INSERT INTO workspaces(id,name,slug,owner_id) VALUES($1,\'Existing\',\'existing\',$2)', [workspace, ids.admin]);
    await pool.query('INSERT INTO boards(id,workspace_id,name) VALUES($1,$2,\'Existing\')', [board, workspace]);
    await pool.query('INSERT INTO lists(id,board_id,title) VALUES($1,$2,\'Existing\')', [list, board]);
    await pool.query('INSERT INTO cards(id,list_id,title,position) VALUES($1,$2,\'Existing Card\',\'a0\')', [card, list]);
    await pool.query('BEGIN'); await pool.query(migration); await pool.query('ROLLBACK');
    expect((await pool.query("SELECT to_regclass('card_attachments') AS name")).rows[0].name).toBeNull();
    await pool.query(migration);
    expect((await pool.query('SELECT title,cover_attachment_id FROM cards WHERE id=$1', [card])).rows)
      .toEqual([{ title: 'Existing Card', cover_attachment_id: null }]);
    const coverMigration = await readFile(new URL('../drizzle/0025_card_cover_color.sql', import.meta.url), 'utf8');
    await pool.query(coverMigration);
    await pool.query(coverMigration);
    service = createAttachmentService(createAttachmentRepository(pool), storage);
    app = await buildApp({ config: settings, repo: createRepository(pool), attachmentService: service,
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    await app.ready();
    for (const [who, id] of Object.entries(ids)) tokens[who] = (await createTokens(settings, () => new Date()).issue(id)).accessToken;
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE users CASCADE'); await pool.query('TRUNCATE attachment_objects CASCADE');
    vi.clearAllMocks(); storage.put.mockResolvedValue(); storage.delete.mockResolvedValue();
    const db = drizzle(pool);
    for (const [who, id] of Object.entries(ids)) await db.insert(users).values({ id, fullName: `${who} synthetic`, email: `${who}@example.invalid` });
    await db.insert(workspaces).values({ id: workspace, name: 'Synthetic', slug: 'synthetic', ownerId: ids.admin });
    await db.insert(boards).values({ id: board, workspaceId: workspace, name: 'Synthetic' });
    await db.insert(boardMembers).values(['admin', 'member', 'observer'].map(who => ({ boardId: board,
      userId: ids[who as keyof typeof ids], role: who === 'admin' ? 'Admin' : who === 'observer' ? 'Observer' : 'Member' })));
    await db.insert(lists).values({ id: list, boardId: board, title: 'Synthetic' });
    await pool.query(`INSERT INTO cards (id,list_id,title,position) VALUES ($1,$3,'Card','a0'),($2,$3,'Other','a1')`, [card, other, list]);
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });
  it('persists a cover color, restricts edits, and switches between color and attachment', async () => {
    const color = '#4271ba';
    expect((await call('PUT', `${base}/cover`, { color }, 'observer')).statusCode).toBe(403);
    expect((await call('PUT', `${base}/cover`, { color: 'red' })).statusCode).toBe(400);
    expect((await call('PUT', `${base}/cover`, { color })).json()).toMatchObject({ data: { coverColor: color } });
    expect((await call('GET', `${base}/attachments`)).json().data).toMatchObject({ coverColor: color, coverAttachment: null });
    expect((await pool.query('SELECT cover_color FROM cards WHERE id=$1', [card])).rows[0].cover_color).toBe(color);
    const image = await attach('cover.png', 'image/png', png);
    expect((await call('PUT', `${base}/cover`, { attachmentId: image.id })).statusCode).toBe(200);
    expect((await pool.query('SELECT cover_color,cover_attachment_id FROM cards WHERE id=$1', [card])).rows[0])
      .toMatchObject({ cover_color: null, cover_attachment_id: image.id });
    expect((await call('PUT', `${base}/cover`, { color })).statusCode).toBe(200);
    expect((await call('DELETE', `${base}/cover`)).statusCode).toBe(200);
    expect((await pool.query('SELECT cover_color,cover_attachment_id FROM cards WHERE id=$1', [card])).rows[0])
      .toMatchObject({ cover_color: null, cover_attachment_id: null });
  });
  it('reports a missing cover-color migration without removing the existing image', async () => {
    const image = await attach('cover.png', 'image/png', png);
    expect((await call('PUT', `${base}/cover`, { attachmentId: image.id })).statusCode).toBe(200);
    await pool.query('ALTER TABLE cards RENAME COLUMN cover_color TO test_cover_color');
    try {
      const response = await call('PUT', `${base}/cover`, { color: '#4271ba' });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ error: { code: 'COVER_COLOR_UNAVAILABLE' } });
      expect((await call('GET', `${base}/attachments`)).json().data).toMatchObject({ coverAttachment: { id: image.id } });
    } finally {
      await pool.query('ALTER TABLE cards RENAME COLUMN test_cover_color TO cover_color');
    }
  });
  it('BDD 1: PDF upload metadata and atomic Activity Log', async () => {
    const file = await attach();
    expect(file).toMatchObject({ cardId: card, filename: 'design_spec.pdf', mimeType: 'application/pdf', sizeBytes: pdf.length,
      uploadedBy: { id: ids.member, name: 'member synthetic' }, isImage: false, isCover: false });
    expect(file.storageKey).toBeUndefined();
    expect((await rows('activity_logs'))[0]).toMatchObject({ action: 'ATTACHMENT_ADDED', description: "đã đính kèm file 'design_spec.pdf'" });
  });
  it('BDD 2: image list, preview and download URL', async () => {
    const file = await attach('mockup.png', 'image/png', png);
    expect(file.isImage).toBe(true);
    expect((await call('GET', `${base}/attachments`, undefined, 'observer')).json().data.attachments).toHaveLength(1);
    const response = await call('GET', `${base}/attachments/${file.id}/url?download=true`, undefined, 'observer');
    expect(response.statusCode).toBe(200); expect(response.json().data.expiresIn).toBe(300);
    expect(storage.getSignedUrl).toHaveBeenCalledWith(expect.any(String), 300, expect.objectContaining({ download: true }));
    expect((await rows('activity_logs'))[0].description).toBe("đã đính kèm ảnh 'mockup.png'");
  });
  it('retains Unicode filenames and permits duplicate display names with unique storage keys', async () => {
    const first = await attach('thiết kế đăng nhập.png', 'image/png', png);
    const second = await attach('thiết kế đăng nhập.png', 'image/png', png);
    expect(first.filename).toBe('thiết kế đăng nhập.png'); expect(second.id).not.toBe(first.id);
    expect(new Set((await rows('card_attachments')).map(r => r.storage_key)).size).toBe(2);
  });
  it('uploader deletion preserves attachment and historical activity', async () => {
    await attach(); await pool.query('DELETE FROM users WHERE id=$1', [ids.member]);
    const response = await call('GET', `${base}/attachments`, undefined, 'admin');
    expect(response.json().data.attachments[0].uploadedBy.id).toBeNull();
    expect((await rows('activity_logs'))[0].actor_user_id).toBeNull();
  });
  it('BDD 3,5: set and clear cover retains attachment', async () => {
    const file = await attach('banner_image.jpg', 'image/jpeg', jpg);
    expect((await call('PUT', `${base}/cover`, { attachmentId: file.id })).json().data.coverAttachment.id).toBe(file.id);
    expect((await call('GET', `${base}/attachments`)).json().data.coverAttachment.id).toBe(file.id);
    expect((await call('DELETE', `${base}/cover`)).json()).toEqual({ data: null });
    expect((await rows('cards')).find(r => r.id === card).cover_attachment_id).toBeNull();
    expect(await rows('card_attachments')).toHaveLength(1); expect(storage.delete).not.toHaveBeenCalled();
  });
  it('uploads, replaces and removes a dedicated cover while retaining ordinary attachments', async () => {
    const original = await attach('original.png', 'image/png', png);
    const uploadCover = (name: string, mime = 'image/png', bytes = png, who = 'member') =>
      call('POST', `${base}/cover`, multipart(name, mime, bytes), who, { 'content-type': 'multipart/form-data; boundary=test-boundary' });
    expect((await uploadCover('bad.pdf', 'application/pdf', pdf)).statusCode).toBe(422);
    expect((await uploadCover('forbidden.png', 'image/png', png, 'observer')).statusCode).toBe(403);
    const firstResponse = await uploadCover('first.png');
    expect(firstResponse.statusCode).toBe(201);
    const first = firstResponse.json().data;
    expect(first).toMatchObject({ cardId: card, filename: 'first.png', isCover: true });
    expect((await call('GET', `${base}/attachments`, undefined, 'observer')).json().data)
      .toEqual({ attachments: [original], coverAttachment: first });
    expect((await call('GET', `${base}/attachments/${first.id}/url?download=false`, undefined, 'observer')).statusCode).toBe(200);

    storage.put.mockRejectedValueOnce(new Error('synthetic storage error'));
    expect((await uploadCover('failed.png')).statusCode).toBe(503);
    expect((await call('GET', `${base}/attachments`)).json().data.coverAttachment).toEqual(first);
    const secondResponse = await uploadCover('second.png');
    expect(secondResponse.statusCode).toBe(201);
    const second = secondResponse.json().data;
    expect((await call('GET', `${base}/attachments/${first.id}/url?download=false`)).statusCode).toBe(404);
    expect((await call('GET', `${base}/attachments`)).json().data).toEqual({ attachments: [original], coverAttachment: second });
    expect((await call('DELETE', `${base}/cover`)).statusCode).toBe(200);
    expect((await call('DELETE', `${base}/cover`)).statusCode).toBe(200);
    expect((await call('GET', `${base}/attachments`)).json().data).toEqual({ attachments: [original], coverAttachment: null });
    expect(storage.delete).toHaveBeenCalledWith(`cards/${card}/covers/${first.id}`);
    expect(storage.delete).toHaveBeenCalledWith(`cards/${card}/covers/${second.id}`);
    expect((await rows('activity_logs')).map(row => row.action)).toEqual(['ATTACHMENT_ADDED']);
  });
  it('exposes cover metadata without a permanent URL in the existing Board cards reader', async () => {
    const file = await attach('cover.png', 'image/png', png);
    await call('PUT', `${base}/cover`, { attachmentId: file.id });
    const result = await createCardListReader(pool)(ids.member, board, cardListQuerySchema.parse({}));
    expect(result.cards.find(row => row.id === card)).toMatchObject({ coverAttachment: { id: file.id, cardId: card,
      filename: 'cover.png', mimeType: 'image/png', isCover: true } });
    expect(JSON.stringify(result)).not.toContain('storageKey');
  });
  it('new private metadata tables have RLS enabled for direct REST access', async () => {
    const result = await pool.query("SELECT relrowsecurity FROM pg_class WHERE relname IN ('card_attachments','attachment_objects')");
    expect(result.rows).toHaveLength(2);
    expect(result.rows.every(r => r.relrowsecurity)).toBe(true);
  });
  it('BDD 4: delete hides file, logs once and cleans storage', async () => {
    const file = await attach();
    for (let i = 0; i < 2; i++) expect((await call('DELETE', `${base}/attachments/${file.id}`)).statusCode).toBe(200);
    expect((await call('GET', `${base}/attachments`)).json().data.attachments).toEqual([]);
    expect((await rows('activity_logs')).filter(r => r.action === 'ATTACHMENT_REMOVED')).toHaveLength(1);
    expect((await rows('card_attachments'))[0].storage_deleted_at).not.toBeNull();
  });
  it('BDD 6: parser rejects >10 MiB before storage; exact limit accepted', async () => {
    const bytes = Buffer.alloc(10 * 1024 * 1024); png.copy(bytes);
    expect((await upload('a.png', 'image/png', Buffer.concat([bytes, Buffer.from('x')]))).statusCode).toBe(413);
    expect(storage.put).not.toHaveBeenCalled();
    expect((await upload('a.png', 'image/png', bytes)).statusCode).toBe(201);
  });
  it.each(['evil.exe', 'evil.bat', 'forged.png'])('BDD 7: rejects %s', async filename => {
    expect((await upload(filename, 'image/png', Buffer.from('MZ executable'))).statusCode).toBe(415);
    expect(await rows('card_attachments')).toHaveLength(0); expect(storage.put).not.toHaveBeenCalled();
  });
  it.each(['observer', 'guest', ''])('BDD 8,9: HTTP permissions for %s on every endpoint', async who => {
    const file = await attach('a.png', 'image/png', png), status = who ? 403 : 401;
    expect((await upload('a.png', 'image/png', png, who)).statusCode).toBe(status);
    for (const [method, path, body] of [
      ['PUT', `${base}/cover`, { attachmentId: file.id }], ['DELETE', `${base}/cover`, undefined],
      ['DELETE', `${base}/attachments/${file.id}`, undefined],
    ] as const) expect((await call(method, path, body, who)).statusCode).toBe(status);
    if (who !== 'observer') for (const path of [`${base}/attachments`, `${base}/attachments/${file.id}/url`]) {
      expect((await call('GET', path, undefined, who)).statusCode).toBe(status);
    }
  });
  it('denies new URLs after Board membership revoked', async () => {
    const file = await attach(); await pool.query('DELETE FROM board_members WHERE user_id=$1', [ids.member]);
    expect((await call('GET', `${base}/attachments/${file.id}/url`)).statusCode).toBe(403);
    expect(storage.getSignedUrl).not.toHaveBeenCalled();
  });
  it('rejects missing, empty and multiple files without side effects', async () => {
    for (const [bytes, count] of [[Buffer.alloc(0), 1], [png, 0], [png, 2]] as const) {
      expect((await upload('a.png', 'image/png', bytes, 'member', count)).statusCode).toBe(400);
    }
    expect(storage.put).not.toHaveBeenCalled();
  });
  it('cross-card cover/delete/URL rejected, PDF and deleted cover rejected', async () => {
    const file = await attach();
    expect((await call('PUT', `${base}/cover`, { attachmentId: file.id })).statusCode).toBe(422);
    expect((await call('PUT', `/api/cards/${other}/cover`, { attachmentId: file.id })).statusCode).toBe(404);
    expect((await call('DELETE', `/api/cards/${other}/attachments/${file.id}`)).statusCode).toBe(404);
    expect((await call('GET', `/api/cards/${other}/attachments/${file.id}/url`)).statusCode).toBe(404);
    await call('DELETE', `${base}/attachments/${file.id}`);
    expect((await call('PUT', `${base}/cover`, { attachmentId: file.id })).statusCode).toBe(404);
    expect((await call('PUT', `${base}/cover`, { attachmentId: randomUUID() })).statusCode).toBe(404);
  });
  it('concurrent covers serialize; concurrent delete clears cover and logs once', async () => {
    const a = await attach('a.png', 'image/png', png), b = await attach('b.png', 'image/png', png);
    const set = await Promise.all([a, b].map(file => call('PUT', `${base}/cover`, { attachmentId: file.id })));
    expect(set.map(r => r.statusCode)).toEqual([200, 200]);
    const cover = (await rows('cards')).find(r => r.id === card).cover_attachment_id;
    expect([a.id, b.id]).toContain(cover);
    const removed = await Promise.all([1, 2].map(() => call('DELETE', `${base}/attachments/${cover}`)));
    expect(removed.map(r => r.statusCode)).toEqual([200, 200]);
    expect((await rows('cards')).find(r => r.id === card).cover_attachment_id).toBeNull();
    expect((await rows('activity_logs')).filter(r => r.action === 'ATTACHMENT_REMOVED')).toHaveLength(1);
  });
  it('storage upload failure yields safe error without metadata/activity', async () => {
    storage.put.mockRejectedValueOnce(new Error('sensitive synthetic provider error'));
    const result = await upload(); expect(result.statusCode).toBe(503); expect(result.body).not.toContain('sensitive');
    expect(await rows('card_attachments')).toEqual([]); expect(await rows('activity_logs')).toEqual([]);
    await service.cleanup(); expect(storage.delete).toHaveBeenCalled();
  });
  it('Activity Log failure rolls back metadata; failed compensation is retried durably', async () => {
    await pool.query("ALTER TABLE activity_logs ADD CONSTRAINT synthetic_failure CHECK (action <> 'ATTACHMENT_ADDED')");
    storage.delete.mockRejectedValueOnce(new Error('synthetic cleanup failure'));
    try { expect((await upload()).statusCode).toBe(503); }
    finally { await pool.query('ALTER TABLE activity_logs DROP CONSTRAINT synthetic_failure'); }
    expect(await rows('card_attachments')).toEqual([]); expect(await rows('activity_logs')).toEqual([]);
    await pool.query('UPDATE attachment_objects SET delete_after=now()');
    await service.cleanup();
    expect((await rows('attachment_objects'))[0].storage_deleted_at).not.toBeNull();
  });
  it('failed storage delete hides metadata immediately and retries', async () => {
    const file = await attach(); storage.delete.mockRejectedValueOnce(new Error('synthetic failure'));
    expect((await call('DELETE', `${base}/attachments/${file.id}`)).statusCode).toBe(200);
    expect((await call('GET', `${base}/attachments`)).json().data.attachments).toEqual([]);
    expect((await rows('card_attachments'))[0].storage_deleted_at).toBeNull();
    await pool.query('UPDATE attachment_objects SET delete_after=now()'); await service.cleanup();
    expect((await rows('card_attachments'))[0].storage_deleted_at).not.toBeNull();
  });
  it('delete Activity Log failure rolls back soft-delete, cover and cleanup scheduling', async () => {
    const file = await attach('a.png', 'image/png', png);
    await call('PUT', `${base}/cover`, { attachmentId: file.id });
    await pool.query("ALTER TABLE activity_logs ADD CONSTRAINT synthetic_delete_failure CHECK (action <> 'ATTACHMENT_REMOVED')");
    try { expect((await call('DELETE', `${base}/attachments/${file.id}`)).statusCode).toBe(503); }
    finally { await pool.query('ALTER TABLE activity_logs DROP CONSTRAINT synthetic_delete_failure'); }
    expect((await rows('card_attachments'))[0].deleted_at).toBeNull();
    expect((await rows('cards')).find(row => row.id === card).cover_attachment_id).toBe(file.id);
    expect((await rows('attachment_objects'))[0].delete_after).toBeNull();
    expect((await rows('activity_logs')).filter(row => row.action === 'ATTACHMENT_REMOVED')).toHaveLength(0);
    expect(storage.delete).not.toHaveBeenCalled();
  });
  it('cleanup cancels a stale deletion schedule when metadata is still live', async () => {
    await attach(); await pool.query('UPDATE attachment_objects SET delete_after=now()');
    await service.cleanup();
    expect(storage.delete).not.toHaveBeenCalled();
    expect((await rows('attachment_objects'))[0]).toMatchObject({ delete_after: null, storage_deleted_at: null });
  });
  it('a lost COMMIT acknowledgement cannot compensate a committed upload', async () => {
    const ackPool = {
      query: pool.query.bind(pool),
      connect: async () => {
        const client = await pool.connect();
        return { query: async (sql: string, values?: unknown[]) => {
          const result = await client.query(sql, values);
          if (sql === 'COMMIT' && storage.put.mock.calls.length > 0) throw new Error('synthetic COMMIT acknowledgement lost');
          return result;
        }, release: () => client.release() } as pg.PoolClient;
      },
    };
    const ackService = createAttachmentService(createAttachmentRepository(ackPool), storage);
    await expect(ackService.upload(ids.member, card, { filename: 'a.png', mimeType: 'image/png', bytes: png })).rejects.toThrow();
    expect(await rows('card_attachments')).toHaveLength(1);
    expect((await rows('attachment_objects'))[0].delete_after).toBeNull();
    expect(storage.delete).not.toHaveBeenCalled();
  });
  it('parallel workers claim each pending orphan once, skipping a locked upload reservation', async () => {
    const repo = createAttachmentRepository(pool), busy = `cards/${card}/${randomUUID()}`, orphan = `cards/${card}/${randomUUID()}`;
    await repo.reserve(busy); await repo.reserve(orphan);
    await pool.query('UPDATE attachment_objects SET delete_after=now()');
    const uploader = await pool.connect();
    try {
      await uploader.query('BEGIN'); await uploader.query('SELECT storage_key FROM attachment_objects WHERE storage_key=$1 FOR UPDATE', [busy]);
      await Promise.all([service.cleanup(), service.cleanup()]);
      expect(storage.delete.mock.calls).toEqual([[orphan]]);
    } finally { await uploader.query('ROLLBACK'); uploader.release(); }
    await service.cleanup(); expect(storage.delete.mock.calls).toEqual([[orphan], [busy]]);
  });
  it('cleanup and a physical Card cascade do not acquire metadata/object locks in reverse order', async () => {
    const file = await attach(); storage.delete.mockRejectedValueOnce(new Error('synthetic deferred cleanup'));
    await call('DELETE', `${base}/attachments/${file.id}`);
    await pool.query('UPDATE attachment_objects SET delete_after=now()');
    let entered!: () => void, resume!: () => void;
    const deleting = new Promise<void>(resolve => { entered = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    storage.delete.mockImplementationOnce(async () => { entered(); await gate; });
    const sweeping = service.cleanup(); await deleting;
    const client = await pool.connect(); let cascade: Promise<unknown> | undefined;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM card_attachments WHERE id=$1 FOR UPDATE', [file.id]);
      cascade = client.query('DELETE FROM cards WHERE id=$1', [card]).then(() => client.query('COMMIT'));
      resume();
      await Promise.all([sweeping, cascade]);
      expect(await rows('card_attachments')).toEqual([]);
      await service.cleanup();
      expect((await rows('attachment_objects'))[0].storage_deleted_at).not.toBeNull();
    } finally {
      resume(); await client.query('ROLLBACK').catch(() => {});
      await Promise.allSettled([sweeping, cascade]); client.release();
    }
  });
  it('a later sweep repairs the metadata cleanup stamp after interruption without deleting bytes again', async () => {
    const file = await attach(); await call('DELETE', `${base}/attachments/${file.id}`);
    await pool.query('UPDATE card_attachments SET storage_deleted_at=NULL WHERE id=$1', [file.id]);
    storage.delete.mockClear(); await service.cleanup();
    expect((await rows('card_attachments'))[0].storage_deleted_at).not.toBeNull();
    expect(storage.delete).not.toHaveBeenCalled();
  });
  it('RLS denies a browser-style role even when it has table SELECT grants', async () => {
    await attach(); const client = await pool.connect();
    try {
      await client.query('BEGIN'); await client.query('CREATE ROLE pbi046_browser NOLOGIN');
      await client.query('GRANT USAGE ON SCHEMA public TO pbi046_browser');
      await client.query('GRANT SELECT ON card_attachments,attachment_objects TO pbi046_browser');
      await client.query('SET LOCAL ROLE pbi046_browser');
      expect((await client.query('SELECT * FROM card_attachments')).rows).toEqual([]);
      expect((await client.query('SELECT * FROM attachment_objects')).rows).toEqual([]);
    } finally { await client.query('ROLLBACK'); client.release(); }
  });
  it('migration FK, indexes, SET NULL, cascade and cleanup survive card deletion', async () => {
    const file = await attach('a.png', 'image/png', png);
    await call('PUT', `${base}/cover`, { attachmentId: file.id });
    const indexes = (await pool.query("SELECT indexname FROM pg_indexes WHERE tablename='card_attachments'")).rows.map(r => r.indexname);
    expect(indexes).toEqual(expect.arrayContaining(['card_attachments_card_created_idx', 'card_attachments_storage_key_unique']));
    await pool.query('DELETE FROM card_attachments WHERE id=$1', [file.id]);
    expect((await rows('cards')).find(r => r.id === card).cover_attachment_id).toBeNull();
    const another = await attach();
    await pool.query('DELETE FROM cards WHERE id=$1', [card]); await service.cleanup();
    expect(await rows('card_attachments')).toEqual([]);
    expect((await rows('attachment_objects')).every(r => r.storage_deleted_at !== null)).toBe(true);
    expect(another.id).toBeTruthy();
  });
});
