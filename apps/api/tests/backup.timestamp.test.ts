import { expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { config, objectKey, retention } from '../src/backup/core.js';
import { runBackup } from '../src/backup/runner.js';
import { SupabaseBackupStorage } from '../src/backup/storage.js';

export function storageFixture() {
  const objects = new Map<string, Buffer>();
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, options) => {
    const path = new URL(String(input)).pathname.replace('/storage/v1/', '');
    const method = options?.method ?? 'GET';
    requests.push(`${method} ${path}`);
    if (path === 'bucket/backups') return Response.json({ public: false });
    if (path === 'object/list/backups') {
      const body = JSON.parse(String(options?.body));
      return Response.json([...objects.keys()].filter(k => k.startsWith(body.prefix)).sort()
        .slice(body.offset, body.offset + body.limit).map(k => ({ name: k.slice(body.prefix.length) })));
    }
    if (path === 'object/backups' && method === 'DELETE') {
      for (const key of JSON.parse(String(options?.body)).prefixes) objects.delete(key);
      return Response.json([]);
    }
    const key = path.replace(/^object\/(authenticated\/)?backups\//, '');
    if (method === 'POST') {
      expect(new Headers(options?.headers).get('x-upsert')).toBe('false');
      if (objects.has(key)) return Response.json({}, { status: 409 });
      objects.set(key, Buffer.from(options?.body as Uint8Array));
      return Response.json({});
    }
    const bytes = objects.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(method === 'HEAD' ? null : new Uint8Array(bytes), { headers: { 'content-length': String(bytes.length) } });
  };
  const c = config({ BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: 'postgresql://fake@localhost/fake',
    BACKUP_STORAGE_ENDPOINT: 'https://example.invalid', BACKUP_STORAGE_TOKEN: 'fake', BACKUP_STORAGE_BUCKET: 'backups',
    ATTACHMENT_BUCKET: 'attachments', BACKUP_STORAGE_PREFIX: 'db', GITHUB_RUN_ID: '12', GITHUB_RUN_ATTEMPT: '1' });
  const storage = new SupabaseBackupStorage(c.endpoint, c.token, c.bucket, c.prefix, c.environment, fetcher);
  return { c, storage, objects, requests, fetcher };
}

it.each(['000', '123', '999'])('normalizes .%sZ to UTC seconds', ms => {
  const date = new Date(`2026-11-26T00:00:00.${ms}Z`);
  expect(objectKey('db/staging/', 'staging', date, '12', '1'))
    .toBe('db/staging/flowboard_staging_2026-11-26T00-00-00Z_run-12_attempt-1.dump');
  expect(date.toISOString()).toBe(`2026-11-26T00:00:00.${ms}Z`);
});
it('normalizes timezone at UTC day boundary without rounding', () => {
  expect(objectKey('db/staging/', 'staging', new Date('2026-11-27T06:59:59.999+07:00'), '12', '1'))
    .toContain('2026-11-26T23-59-59Z');
});
it('rejects invalid timestamp', () => {
  expect(() => objectKey('db/staging/', 'staging', new Date('invalid'), '12', '1')).toThrow();
});
it('runs fractional timestamps through upload, download, manifest and retention without unsafe collisions', async () => {
  const f = storageFixture();
  const bytes = Buffer.from('synthetic pg archive');
  const pg = { precheck: async () => {}, dump: async (path: string) => { await writeFile(path, bytes); }, validate: async () => {} };
  f.objects.set('db/prod/foreign.dump', Buffer.from('foreign'));
  for (let run = 10; run <= 13; run++) {
    const result = await runBackup({ ...f.c, run: String(run) }, pg, f.storage, new Date('2026-11-26T00:00:00.123Z'));
    expect(result.retained).toBe(Math.min(run - 9, 3));
    expect(result.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  }
  const keys = await f.storage.verifiedKeys();
  expect(keys).toHaveLength(3);
  expect(retention(keys, f.c.prefix, f.c.environment, 3).remove).toEqual([]);
  expect(keys.map(k => /_run-(\d+)_/.exec(k)![1])).toEqual(['13', '12', '11']);
  for (const key of keys) {
    const response = await f.fetcher(`${f.c.endpoint}/storage/v1/object/authenticated/backups/${key}`);
    const downloaded = Buffer.from(await response.arrayBuffer());
    expect(downloaded).toEqual(bytes);
    const manifest = JSON.parse(f.objects.get(key + '.verified.json')!.toString());
    expect(manifest).toEqual({ schemaVersion: 1, key, archiveBytes: bytes.length,
      sha256: createHash('sha256').update(downloaded).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' });
    await f.storage.verify(key, manifest);
  }
  const snapshot = new Map(f.objects);
  const repeated = await runBackup({ ...f.c, run: '13' }, pg, f.storage, new Date('2026-11-26T00:00:00.999Z'));
  expect(repeated.deleted).toBe(0);
  expect(f.objects).toEqual(snapshot);
  await expect(runBackup({ ...f.c, run: '13' }, { ...pg, dump: async path => { await writeFile(path, 'different bytes'); } },
    f.storage, new Date('2026-11-26T00:00:00.999Z'))).rejects.toThrow('FAILED UPLOAD OBJECT_COLLISION');
  expect(f.objects).toEqual(snapshot);
  await expect(f.storage.upload('db/prod/foreign.dump', bytes)).rejects.toThrow('OBJECT_SCOPE');
  await expect(f.storage.remove('db/prod/foreign.dump')).rejects.toThrow('OBJECT_SCOPE');
  expect(f.objects.get('db/prod/foreign.dump')!.toString()).toBe('foreign');
});
