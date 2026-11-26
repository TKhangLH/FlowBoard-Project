import { expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { SupabaseBackupStorage } from '../src/backup/storage.js';
import { config } from '../src/backup/core.js';
import { runBackup, type Manifest } from '../src/backup/runner.js';

const tokens = ['sb_secret_synthetic_backup_test', 'synthetic-legacy-jwt'];
const key = 'db/staging/flowboard_staging_2026-11-26T00-00-00Z_run-182_attempt-1.dump';
const bytes = Buffer.from('synthetic archive');
const manifest: Manifest = { schemaVersion: 1, key, archiveBytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' };
type Recorded = { path: string; method: string; headers: Headers };
function fixture(token: string, handler: typeof fetch) {
  const requests: Recorded[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    requests.push({ path: new URL(String(input)).pathname.replace('/storage/v1/', ''),
      method: init?.method ?? 'GET', headers: new Headers(init?.headers) });
    return handler(input, init);
  };
  const storage = new SupabaseBackupStorage('https://example.invalid', token, 'backups', 'db/staging/', 'staging', fetcher, async () => {});
  return { storage, requests };
}
function assertAuthentication(requests: Recorded[], token: string) {
  expect(requests.length).toBeGreaterThan(0);
  for (const { headers } of requests) {
    expect(headers.get('apikey')).toBe(token);
    expect(headers.get('authorization')).toBe(token.startsWith('sb_secret_') ? null : `Bearer ${token}`);
    if (token.startsWith('sb_secret_')) {
      expect([...headers].filter(([, value]) => value.includes(token)).map(([name]) => name)).toEqual(['apikey']);
    }
  }
}

it.each(tokens)('authenticates the full private backup/manifest/download/list/retention flow with %s', async token => {
  const objects = new Map<string, Buffer>();
  objects.set('db/prod/foreign.dump', Buffer.from('foreign'));
  const f = fixture(token, async (input, init) => {
    const path = new URL(String(input)).pathname.replace('/storage/v1/', '');
    const method = init?.method ?? 'GET';
    if (path === 'bucket/backups') return Response.json({ public: false });
    if (path === 'object/list/backups') {
      const body = JSON.parse(String(init?.body));
      return Response.json([...objects.keys()].filter(k => k.startsWith(body.prefix)).sort()
        .slice(body.offset, body.offset + body.limit).map(k => ({ name: k.slice(body.prefix.length) })));
    }
    if (method === 'DELETE') {
      for (const name of JSON.parse(String(init?.body)).prefixes) objects.delete(name);
      return Response.json([]);
    }
    const name = path.replace(/^object\/(authenticated\/)?backups\//, '');
    if (method === 'POST') {
      if (objects.has(name)) return new Response(null, { status: 409 });
      objects.set(name, Buffer.from(init?.body as Uint8Array));
      return Response.json({});
    }
    const content = objects.get(name);
    if (!content) return new Response(null, { status: 404 });
    return new Response(method === 'HEAD' ? null : new Uint8Array(content), { headers: { 'content-length': String(content.length) } });
  });
  const c = config({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: 'postgresql://fake@localhost/fake',
    BACKUP_STORAGE_ENDPOINT: 'https://example.invalid', BACKUP_STORAGE_TOKEN: token, BACKUP_STORAGE_BUCKET: 'backups',
    ATTACHMENT_BUCKET: 'attachments', BACKUP_STORAGE_PREFIX: 'db', GITHUB_RUN_ID: '182', GITHUB_RUN_ATTEMPT: '1' });
  const pg = { precheck: async () => {}, dump: async (path: string) => { await writeFile(path, bytes); }, validate: async () => {} };
  for (let run = 182; run <= 185; run++) {
    const result = await runBackup({ ...c, run: String(run) }, pg, f.storage, new Date('2026-11-26T00:00:00.123Z'));
    expect(result.retained).toBe(Math.min(run - 181, 3));
    expect(result.deleted).toBe(run === 185 ? 1 : 0);
    expect(result.sha256).toBe(manifest.sha256);
  }
  const keys = await f.storage.verifiedKeys();
  expect(keys).toHaveLength(3);
  expect(objects.has(key)).toBe(false);
  expect(objects.get('db/prod/foreign.dump')!.toString()).toBe('foreign');
  expect(f.requests.some(r => r.path === 'bucket/backups' && r.method === 'GET')).toBe(true);
  expect(f.requests.some(r => r.path.startsWith('object/backups/') && r.method === 'POST'
    && r.headers.get('x-upsert') === 'false' && r.headers.get('content-type') === 'application/octet-stream')).toBe(true);
  expect(f.requests.some(r => r.path.startsWith('object/authenticated/') && r.method === 'GET')).toBe(true);
  expect(f.requests.some(r => r.method === 'HEAD')).toBe(true);
  expect(f.requests.some(r => r.path === 'object/list/backups' && r.method === 'POST')).toBe(true);
  expect(f.requests.filter(r => r.method === 'DELETE')).toHaveLength(2);
  assertAuthentication(f.requests, token);
});

it.each(tokens.flatMap(token => [400, 404].map(status => ({ token, status }))))('authenticates legacy not-found info probe ($token, $status)', async ({ token, status }) => {
  const f = fixture(token, async (input, init) => {
    if (init?.method === 'HEAD') return new Response(null, { status: 400 });
    if (String(input).includes('/object/info/authenticated/')) return Response.json({ statusCode: '404', error: 'NoSuchKey' }, { status });
    return Response.json({});
  });
  await f.storage.upload(key, bytes);
  expect(f.requests.map(r => r.method)).toEqual(['HEAD', 'GET', 'POST']);
  expect(f.requests[1].path).toContain('object/info/authenticated/');
  assertAuthentication(f.requests, token);
});

it.each(tokens.flatMap(token => [401, 403].flatMap(status => ['request', 'probe'].map(phase => ({ token, status, phase })))))
('rejects HTTP $status at $phase without upload/retry ($token)', async ({ token, status, phase }) => {
  const f = fixture(token, async (_input, init) => new Response(null, { status: phase === 'probe' && init?.method === 'HEAD' ? 400 : status }));
  await expect(f.storage.upload(key, bytes)).rejects.toThrow(`HTTP_${status}`);
  expect(f.requests).toHaveLength(phase === 'probe' ? 2 : 1);
  expect(f.requests.some(r => r.method === 'POST')).toBe(false);
  assertAuthentication(f.requests, token);
});
it.each(tokens)('rejects missing archive download with HTTP 404 (%s)', async token => {
  const f = fixture(token, async (_input, init) => init?.method === 'HEAD'
    ? new Response(null, { headers: { 'content-length': String(bytes.length) } }) : new Response(null, { status: 404 }));
  await expect(f.storage.verify(key, manifest)).rejects.toThrow('HTTP_404');
  expect(f.requests).toHaveLength(2);
  assertAuthentication(f.requests, token);
});
it.each(tokens)('keeps public bucket and foreign object protections (%s)', async token => {
  const f = fixture(token, async () => Response.json({ public: true }));
  await expect(f.storage.initialize()).rejects.toThrow('PRIVATE_BUCKET_REQUIRED');
  await expect(f.storage.upload('db/prod/foreign.dump', bytes)).rejects.toThrow('OBJECT_SCOPE');
  await expect(f.storage.remove('db/prod/foreign.dump')).rejects.toThrow('OBJECT_SCOPE');
  expect(f.requests).toHaveLength(1);
  assertAuthentication(f.requests, token);
});
