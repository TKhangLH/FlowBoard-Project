import { afterAll, beforeAll, expect, it } from 'vitest';
import pg from 'pg';
import { writeFile, mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../src/backup/core.js';
import { PostgresBackup } from '../src/backup/pg.js';
import { SupabaseBackupStorage } from '../src/backup/storage.js';
import { runBackup } from '../src/backup/runner.js';

const enabled = process.env.PBI004_ALLOW_DISPOSABLE === 'true';
const test = enabled ? it : it.skip;
let db: pg.Pool;
let url: string;
const objects = new Map<string, Buffer>();
// In-memory Storage HTTP contract; no request can leave the process.
const fetcher: typeof fetch = async (input, options) => {
  const path = new URL(String(input)).pathname.replace('/storage/v1/', '');
  const method = options?.method ?? 'GET';
  if (path === 'bucket/backups') return Response.json({ public: false });
  if (path === 'object/list/backups') {
    const body = JSON.parse(String(options?.body));
    return Response.json([...objects.keys()].filter(k => k.startsWith(body.prefix)).sort().slice(body.offset, body.offset + body.limit)
      .map(k => ({ name: k.slice(body.prefix.length), id: k })));
  }
  if (path === 'object/backups' && method === 'DELETE') {
    for (const key of JSON.parse(String(options?.body)).prefixes) objects.delete(key);
    return Response.json([]);
  }
  const key = path.replace(/^object\/(authenticated\/)?backups\//, '');
  if (method === 'POST') {
    if (objects.has(key)) return Response.json({}, { status: 409 });
    objects.set(key, Buffer.from(options?.body as Uint8Array)); return Response.json({});
  }
  const bytes = objects.get(key);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(method === 'HEAD' ? null : new Uint8Array(bytes), { headers: { 'content-length': String(bytes.length) } });
};
beforeAll(async () => {
  if (!enabled) return;
  url = process.env.PBI004_TEST_DATABASE_URL!;
  const parsed = new URL(url);
  const id = process.env.PBI004_DISPOSABLE_ID;
  if (!id || !/^[a-f0-9]{32}$/.test(id) || parsed.hostname !== '127.0.0.1' || parsed.username !== 'flowboard_disposable'
    || parsed.pathname !== `/flowboard_test_pbi004_${id}`) throw new Error('Disposable database required');
  db = new pg.Pool({ connectionString: url });
  const marker = await db.query('SELECT run_id FROM pbi004_disposable_marker');
  expect(marker.rows).toEqual([{ run_id: id }]);
  await db.query("CREATE TABLE backup_smoke(id integer PRIMARY KEY, label text); INSERT INTO backup_smoke VALUES (1,'synthetic one'),(2,'synthetic two')");
});
afterAll(async () => { await db?.end(); });
test('real pg_dump, archive validation, verified upload/download and N=3 retention', async () => {
  const c = config({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: url, BACKUP_STORAGE_ENDPOINT: 'https://example.invalid',
    BACKUP_STORAGE_TOKEN: 'fake', BACKUP_STORAGE_BUCKET: 'backups', ATTACHMENT_BUCKET: 'attachments',
    BACKUP_STORAGE_PREFIX: 'db', GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '1' });
  const adapter = new PostgresBackup(url, process.env.PBI004_PG_BIN);
  const storage = new SupabaseBackupStorage(c.endpoint, c.token, c.bucket, c.prefix, c.environment, fetcher);
  objects.set('db/prod/foreign.dump', Buffer.from('foreign'));
  objects.set('db/staging/attachment', Buffer.from('foreign'));
  for (let day = 1; day <= 5; day++) {
    const report = await runBackup(c, adapter, storage, new Date(`2026-11-0${day}T02:17:00Z`));
    expect(report.retained).toBe(Math.min(day, 3));
  }
  const keys = await storage.verifiedKeys();
  expect(keys).toHaveLength(3);
  expect(keys.every(key => /2026-11-0[345]/.test(key))).toBe(true);
  expect(objects.has('db/prod/foreign.dump')).toBe(true);
  expect(objects.has('db/staging/attachment')).toBe(true);
  const bytes = objects.get(keys[0])!;
  const manifest = JSON.parse(objects.get(keys[0] + '.verified.json')!.toString());
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(manifest.sha256);
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'flowboard-backup-qa-'));
  try {
    const path = join(directory, 'download.dump'); await writeFile(path, bytes);
    await adapter.validate(path);
  } finally {
    if (await realpath(directory) !== directory || dirname(directory) !== root) throw new Error('Temporary scope mismatch');
    await rm(directory, { recursive: true });
  }
});
test('rejects corrupt archive with real pg_restore', async () => {
  const root = await realpath(tmpdir()); const directory = await mkdtemp(join(root, 'flowboard-backup-qa-'));
  try {
    const path = join(directory, 'corrupt.dump'); await writeFile(path, 'synthetic corruption');
    await expect(new PostgresBackup(url, process.env.PBI004_PG_BIN).validate(path)).rejects.toThrow('PG_COMMAND_FAILED');
  } finally {
    if (await realpath(directory) !== directory || dirname(directory) !== root) throw new Error('Temporary scope mismatch');
    await rm(directory, { recursive: true });
  }
});
test('real PostgreSQL backup at .123Z uploads, downloads and remains verified in retention', async () => {
  const c = config({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: url, BACKUP_STORAGE_ENDPOINT: 'https://example.invalid',
    BACKUP_STORAGE_TOKEN: 'fake', BACKUP_STORAGE_BUCKET: 'backups', ATTACHMENT_BUCKET: 'attachments',
    BACKUP_STORAGE_PREFIX: 'fractional', GITHUB_RUN_ID: '182', GITHUB_RUN_ATTEMPT: '1' });
  const adapter = new PostgresBackup(url, process.env.PBI004_PG_BIN);
  const storage = new SupabaseBackupStorage(c.endpoint, c.token, c.bucket, c.prefix, c.environment, fetcher);
  const result = await runBackup(c, adapter, storage, new Date('2026-11-26T00:00:00.123Z'));
  expect(result.status).toBe('SUCCESS');
  expect(result.retained).toBe(1);
  expect(result.deleted).toBe(0);
  const key = 'fractional/staging/flowboard_staging_2026-11-26T00-00-00Z_run-182_attempt-1.dump';
  expect(await storage.verifiedKeys()).toEqual([key]);
  const response = await fetcher(`https://example.invalid/storage/v1/object/authenticated/backups/${key}`);
  expect(response.ok).toBe(true);
  const bytes = Buffer.from(await response.arrayBuffer());
  const manifest = JSON.parse(objects.get(key + '.verified.json')!.toString());
  expect(manifest.key).toBe(key);
  expect(manifest.sha256).toBe(result.sha256);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(result.sha256);
  await storage.verify(key, manifest);
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'flowboard-backup-qa-'));
  try {
    const path = join(directory, 'fractional.dump');
    await writeFile(path, bytes);
    await adapter.validate(path);
  } finally {
    if (await realpath(directory) !== directory || dirname(directory) !== root) throw new Error('Temporary scope mismatch');
    await rm(directory, { recursive: true });
  }
});
test('unreachable loopback database fails before dump', async () => {
  await expect(new PostgresBackup('postgresql://fake@127.0.0.1:1/fake?connect_timeout=1', process.env.PBI004_PG_BIN).precheck()).rejects.toThrow();
});
