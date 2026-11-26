import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { SupabaseBackupStorage } from '../src/backup/storage.js';
import type { Manifest } from '../src/backup/runner.js';
const key = 'db/staging/flowboard_staging_2026-11-25T00-00-00Z_run-1_attempt-1.dump';
const bytes = Buffer.from('synthetic');
const manifest: Manifest = { schemaVersion: 1, key, archiveBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const adapter = (fetcher: ReturnType<typeof vi.fn>) => new SupabaseBackupStorage('https://example.invalid', 'fake', 'backups', 'db/staging/', 'staging', fetcher as typeof fetch, async () => {});
it('rejects public buckets', async () => {
  await expect(adapter(vi.fn(async () => json({ public: true }))).initialize()).rejects.toThrow('PRIVATE');
});
it('verifies HEAD size and downloaded checksum', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { headers: { 'content-length': String(bytes.length) } }))
    .mockResolvedValueOnce(new Response(bytes));
  await adapter(fetcher).verify(key, manifest);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('rejects missing or incorrect object size', async () => {
  await expect(adapter(vi.fn(async () => new Response(null, { headers: { 'content-length': '1' } }))).verify(key, manifest)).rejects.toThrow('SIZE');
});
it('rejects corrupt downloaded bytes', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { headers: { 'content-length': String(bytes.length) } }))
    .mockResolvedValueOnce(new Response('corrupt'));
  await expect(adapter(fetcher).verify(key, manifest)).rejects.toThrow('CHECKSUM');
});
it('lists every page before returning candidates; markers do not count', async () => {
  const page = Array.from({ length: 100 }, (_, i) => ({ name: `foreign-${i}`, id: `id-${i}` }));
  const fetcher = vi.fn().mockResolvedValueOnce(json(page)).mockResolvedValueOnce(json([
    { name: key.split('/').at(-1), id: 'archive' }, { name: key.split('/').at(-1) + '.verified.json', id: 'marker' },
  ])).mockResolvedValueOnce(json(manifest)).mockResolvedValueOnce(new Response(null, { headers: { 'content-length': String(bytes.length) } }));
  expect(await adapter(fetcher).verifiedKeys()).toEqual([key]);
  expect(JSON.parse(fetcher.mock.calls[1][1].body).offset).toBe(100);
});
it('fails on second page errors without returning a partial list', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json(Array.from({ length: 100 }, (_, i) => ({ name: `foreign-${i}`, id: `${i}` }))))
    .mockResolvedValue(json({}, 403));
  await expect(adapter(fetcher).verifiedKeys()).rejects.toThrow('HTTP_403');
});
it('retries 503 but not 403', async () => {
  const transient = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValue(json({ public: false }));
  await adapter(transient).initialize(); expect(transient).toHaveBeenCalledTimes(2);
  const forbidden = vi.fn(async () => json({}, 403));
  await expect(adapter(forbidden).initialize()).rejects.toThrow(); expect(forbidden).toHaveBeenCalledTimes(1);
});
it('rejects out-of-scope deletes before HTTP', async () => {
  const fetcher = vi.fn(); await expect(adapter(fetcher).remove('db/prod/foreign.dump')).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it('refuses success when deleted archive still exists', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json([])).mockResolvedValueOnce(new Response(null));
  await expect(adapter(fetcher).remove(key)).rejects.toThrow('DELETE');
});
it('handles Supabase legacy HTTP 400 with explicit NoSuchKey through info probe', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockResolvedValueOnce(json({ statusCode: '404', error: 'NoSuchKey', message: 'Object not found' }, 400))
    .mockResolvedValueOnce(json({}));
  await adapter(fetcher).upload(key, bytes);
  expect(fetcher.mock.calls[1][0]).toContain('/object/info/authenticated/');
  expect(fetcher.mock.calls[2][1].method).toBe('POST');
});
it('reconciles ambiguous upload success by reading remote bytes without overwriting', async () => {
  let committed = false; let posts = 0;
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === 'POST') { posts++; committed = true; throw new TypeError('synthetic timeout'); }
    if (!committed) return new Response(null, { status: 404 });
    return new Response(options.method === 'HEAD' ? null : bytes, { headers: { 'content-length': String(bytes.length) } });
  });
  await adapter(fetcher).upload(key, bytes);
  expect(posts).toBe(1);
});
