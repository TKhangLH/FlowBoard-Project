import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { createRepository } from '../src/db/repository.js';
import { createCommentPostgresRepository } from '../src/comments/comment.repository.js';
import { users, workspaces, boards, boardMembers, lists, cards, commentMentions } from '../src/db/schema.js';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { createTokens } from '../src/tokens.js';
import { notificationRecipients } from '../src/comments/mention.js';
import { config, origin } from './helpers.js';
import { requirePbi049Database } from './pbi049-disposable-guard.js';
import { createCurrentTable } from './invitation.ddl.fixture.js';

describe.skipIf(process.env.PBI049_ALLOW_DISPOSABLE !== 'true')('PBI-049 isolated PostgreSQL API', () => {
  let pool: pg.Pool; let app: FastifyInstance;
  const settings = config();
  const ids = { admin: randomUUID(), member: randomUUID(), observer: randomUUID(), target: randomUUID(), outsider: randomUUID() };
  const access: Record<string, string> = {};
  const workspaceId = randomUUID(), boardId = randomUUID(), listId = randomUUID(), cardId = randomUUID();
  const names = { admin: 'Admin User', member: 'Member User', observer: 'Observer User', target: 'Trần Thị B', outsider: 'Người đã rời' };
  const base = `/api/cards/${cardId}`;
  const content = 'Cần @Trần Thị B kiểm tra.';
  async function call(method: InjectOptions['method'], url: string, payload?: object, who = 'member') {
    return app.inject({ method, url, ...(payload ? { payload } : {}), headers: {
      ...origin, ...(who ? { authorization: `Bearer ${access[who]}` } : {}),
    } });
  }
  async function post(text = content, extra = {}) {
    const result = await call('POST', `${base}/comments`, { content: text, ...extra });
    expect(result.statusCode).toBe(201);
    return result.json().data;
  }
  const count = async () => Number((await pool.query('SELECT count(*) FROM comment_mentions')).rows[0].count);
  beforeAll(async () => {
    const guarded = requirePbi049Database(process.env);
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, max: 10,
      options: '-c statement_timeout=10000 -c lock_timeout=5000' });
    expect((await pool.query('SELECT run_id FROM pbi049_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }]);
    expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi049_${guarded.runId}`);
    // Build the historical baseline before applying the additive cover FK: cards
    // and card_attachments now form a cycle that a table-at-a-time fixture cannot create.
    await createCurrentTable(pool, users);
    for (const migration of ['0002_workspace', '0003_board_children_schema', '0004_card_due_date',
      '0005_gigantic_bucky', '0006_views_schema_and_indexes', '0009_board_archive', '0014_card_attachments']) {
      await pool.query(await readFile(new URL(`../drizzle/${migration}.sql`, import.meta.url), 'utf8'));
    }
    // Use actual additive SQL, not a schema-generated substitute for the new table.
    await pool.query(await readFile(new URL('../drizzle/0012_comment_mentions.sql', import.meta.url), 'utf8'));
    app = await buildApp({ config: settings, repo: createRepository(pool), commentRepo: createCommentPostgresRepository(pool),
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    await app.ready();
    for (const [who, id] of Object.entries(ids)) access[who] = (await createTokens(settings, () => new Date()).issue(id)).accessToken;
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE users CASCADE');
    const db = drizzle(pool);
    for (const [who, id] of Object.entries(ids)) await db.insert(users).values({ id,
      fullName: names[who as keyof typeof names], email: `${who}@example.invalid` });
    await db.insert(workspaces).values({ id: workspaceId, name: 'Synthetic', slug: 'synthetic', ownerId: ids.admin });
    await db.insert(boards).values({ id: boardId, workspaceId, name: 'Synthetic Board' });
    await db.insert(boardMembers).values(['admin', 'member', 'observer', 'target'].map(who => ({ boardId,
      userId: ids[who as keyof typeof ids], role: who === 'admin' ? 'Admin' : who === 'observer' ? 'Observer' : 'Member' })));
    await db.insert(lists).values({ id: listId, boardId, title: 'List', position: 1 });
    await db.insert(cards).values({ id: cardId, listId, title: 'Card', position: 'a0' });
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('migration matches Drizzle columns and constraints preserve legacy comments', async () => {
    const meta = getTableConfig(commentMentions);
    const columns = (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='comment_mentions'")).rows;
    expect(columns.map(row => row.column_name).sort()).toEqual(meta.columns.map(column => column.name).sort());
    const fks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid='comment_mentions'::regclass AND contype='f'")).rows;
    expect(fks.map(row => row.conname).sort()).toEqual(meta.foreignKeys.map(fk => fk.getName()).sort());
    const checks = (await pool.query("SELECT conname FROM pg_constraint WHERE conrelid='comment_mentions'::regclass AND contype='c'")).rows;
    expect(checks.map(row => row.conname)).toEqual(meta.checks.map(check => check.name));
    const indexes = (await pool.query("SELECT indexname FROM pg_indexes WHERE tablename='comment_mentions'")).rows;
    expect(indexes.map(row => row.indexname).sort()).toEqual(['comment_mentions_pkey', 'comment_mentions_user_idx']);
    await post('Legacy plain comment');
    expect(await count()).toBe(0);
  });
  it('BDD 1/5: suggestions, Vietnamese filter, empty search and literal wildcard', async () => {
    const all = await call('GET', `${base}/mention-suggestions`);
    expect(all.statusCode).toBe(200); expect(all.json().data).toHaveLength(4);
    const filtered = await call('GET', `${base}/mention-suggestions?q=${encodeURIComponent('trần')}`);
    expect(filtered.json().data).toEqual([{ id: ids.target, fullName: names.target }]);
    for (const q of ['NgườiKhôngTồnTại', '%', '_']) {
      expect((await call('GET', `${base}/mention-suggestions?q=${encodeURIComponent(q)}`)).json().data).toEqual([]);
    }
  });
  it('BDD 2: create and list stable identity and self-notification exclusion', async () => {
    const created = await post(`${content} @Member User`);
    expect(created.mentions.map((m: { userId: string }) => m.userId)).toEqual([ids.target, ids.member]);
    expect(notificationRecipients(created.mentions, ids.member)).toEqual([ids.target]);
    expect((await call('GET', `${base}/comments`)).json().data[0].mentions).toEqual(created.mentions);
  });
  it('BDD 3: edit retains target, adds admin, then removes target', async () => {
    const created = await post();
    const edit = await call('PATCH', `/api/comments/${created.id}`, { content: '@Trần Thị B @Admin User' });
    expect(edit.statusCode).toBe(200); expect(edit.json().data.mentions).toHaveLength(2); expect(await count()).toBe(2);
    const removed = await call('PATCH', `/api/comments/${created.id}`, { content: '@Admin User' });
    expect(removed.json().data.mentions[0].userId).toBe(ids.admin); expect(await count()).toBe(1);
  });
  it('BDD 4: deletes comment and cascades mentions', async () => {
    const created = await post(); expect(await count()).toBe(1);
    expect((await call('DELETE', `/api/comments/${created.id}`)).statusCode).toBe(200);
    expect(await count()).toBe(0);
  });
  it('BDD 6: duplicate occurrences have one persisted target', async () => {
    const created = await post('@Trần Thị B, @Trần Thị B');
    expect(created.mentions).toHaveLength(2); expect(await count()).toBe(1);
    expect(notificationRecipients(created.mentions, ids.member)).toEqual([ids.target]);
  });
  it('BDD 7: departed member stays highlighted and inactive through read and edit', async () => {
    const created = await post();
    await pool.query('DELETE FROM board_members WHERE board_id=$1 AND user_id=$2', [boardId, ids.target]);
    const listed = (await call('GET', `${base}/comments`)).json().data[0];
    expect(listed.mentions[0]).toMatchObject({ isActive: false, displayName: names.target });
    expect(notificationRecipients(listed.mentions, ids.member)).toEqual([]);
    const edited = await call('PATCH', `/api/comments/${created.id}`, { content: `${content} Đã xong.` });
    expect(edited.json().data.mentions[0]).toMatchObject({ isActive: false, displayName: names.target });
  });
  it('BDD 7: unavailable selected identity becomes inert without global user lookup', async () => {
    const text = `@${names.outsider}`;
    const created = await post(text, { mentions: [{ userId: ids.outsider, start: 0, end: text.length }] });
    expect(created.mentions[0]).toMatchObject({ userId: null, isActive: false, displayName: names.outsider });
  });
  it('BDD 8 approved RBAC exception: Observer cannot suggest, create or edit', async () => {
    const created = await post();
    for (const result of [
      await call('GET', `${base}/mention-suggestions`, undefined, 'observer'),
      await call('POST', `${base}/comments`, { content }, 'observer'),
      await call('PATCH', `/api/comments/${created.id}`, { content }, 'observer'),
    ]) expect(result.statusCode).toBe(403);
    expect(await count()).toBe(1);
  });
  it('BDD 9: escapes XSS while keeping plain text and mention offsets', async () => {
    const text = "@Trần Thị B <script>alert('XSS');</script><img src=x onerror=alert(1)>";
    const created = await post(text);
    expect(created.content).toBe(text);
    expect(created.contentHtml).not.toContain('<');
    expect(created.contentHtml).toContain('&lt;script&gt;');
    expect(created.mentions[0].displayName).toBe(names.target);
    expect((await call('GET', `${base}/comments`)).json().data[0].contentHtml).toBe(created.contentHtml);
  });
  it('rejects unauthenticated, outsider and malformed query requests', async () => {
    expect((await call('GET', `${base}/mention-suggestions`, undefined, '')).statusCode).toBe(401);
    expect((await call('GET', `${base}/mention-suggestions`, undefined, 'outsider')).statusCode).toBe(403);
    expect((await call('GET', `${base}/mention-suggestions?q=${'a'.repeat(101)}`)).statusCode).toBe(400);
    expect((await call('GET', '/api/cards/invalid/mention-suggestions')).statusCode).toBe(400);
    expect((await call('GET', `/api/cards/${randomUUID()}/mention-suggestions`)).statusCode).toBe(404);
  });
  it('invalid range rolls back comment insert and mention changes on update', async () => {
    const invalid = { mentions: [{ userId: ids.target, start: 4, end: 5 }] };
    expect((await call('POST', `${base}/comments`, { content, ...invalid })).statusCode).toBe(400);
    expect((await call('GET', `${base}/comments`)).json().data).toHaveLength(0);
    const created = await post();
    expect((await call('PATCH', `/api/comments/${created.id}`, { content, ...invalid })).statusCode).toBe(400);
    expect((await call('GET', `${base}/comments`)).json().data[0].mentions).toEqual(created.mentions);
    expect(await count()).toBe(1);
  });
  it('explicit empty selection clears mentions; non-author cannot edit', async () => {
    const created = await post();
    expect((await call('PATCH', `/api/comments/${created.id}`, { content, mentions: [] }, 'admin')).statusCode).toBe(403);
    const edit = await call('PATCH', `/api/comments/${created.id}`, { content, mentions: [] });
    expect(edit.json().data.mentions).toEqual([]); expect(await count()).toBe(0);
  });
  it('user deletion retains inactive display snapshot; card deletion cascades', async () => {
    await post();
    await pool.query('DELETE FROM users WHERE id=$1', [ids.target]);
    expect((await call('GET', `${base}/comments`)).json().data[0].mentions[0]).toMatchObject({ userId: null, isActive: false, displayName: names.target });
    await pool.query('DELETE FROM cards WHERE id=$1', [cardId]);
    expect(await count()).toBe(0);
  });
  it('explicit identity disambiguates duplicate names and cannot spoof an active user', async () => {
    await pool.query('UPDATE users SET full_name=$1 WHERE id=$2', [names.target, ids.admin]);
    const text = '@Trần Thị B';
    const ambiguous = await post(text); expect(ambiguous.mentions).toEqual([]);
    const selected = await post(text, { mentions: [{ userId: ids.target, start: 0, end: text.length }] });
    expect(selected.mentions[0].userId).toBe(ids.target);
    expect((await call('POST', `${base}/comments`, { content: text,
      mentions: [{ userId: ids.member, start: 0, end: text.length }] })).statusCode).toBe(400);
  });
  it('validates mention request shape and count at the HTTP boundary', async () => {
    for (const mentions of [
      [{ userId: 'bad', start: 0, end: 11 }],
      [{ userId: ids.target, start: 0.5, end: 11 }],
      [{ userId: ids.target, start: 0, end: 11, unexpected: true }],
      Array.from({ length: 101 }, () => ({ userId: ids.target, start: 0, end: 11 })),
    ]) expect((await call('POST', `${base}/comments`, { content, mentions })).statusCode).toBe(400);
    expect(await count()).toBe(0);
  });
  it('concurrent edits keep final content and mention records consistent', async () => {
    const created = await post();
    const responses = await Promise.all(['@Admin User', '@Trần Thị B'].map(text =>
      call('PATCH', `/api/comments/${created.id}`, { content: text })));
    expect(responses.map(response => response.statusCode)).toEqual([200, 200]);
    const last = (await call('GET', `${base}/comments`)).json().data[0];
    expect(last.mentions).toHaveLength(1);
    expect(last.content).toBe(`@${last.mentions[0].displayName}`);
    expect(await count()).toBe(1);
  });
});
