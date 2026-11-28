import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { storagePreflight, preflightEnvironment, guardedStorageFetch, preflightChildReport } from '../src/restore/storage-preflight.js';
import { syntheticStorageCredentials, syntheticStorageToken } from './restore.storage-fixture.js';
import { UnsupportedArchiveExtensions } from '../src/restore/extensions.js';
// The standalone Storage flow must not import application/bootstrap or database adapters.
vi.mock('pg', () => { throw new Error('Database client imported by Storage preflight'); });
vi.mock('../src/restore/pg.js', () => { throw new Error('Restore adapter imported by Storage preflight'); });
const endpoint = 'https://uqmlelsmgadoxhnxgcck.supabase.co';
const prefix = 'database-backups/staging/';
const bucket = 'flowboard-db-backups';
const key = (run = '10') => `${prefix}flowboard_staging_2026-11-26T00-00-00Z_run-${run}_attempt-1.dump`;
const { PBI036_STORAGE_PUBLISHABLE_KEY: publishableKey, PBI036_STORAGE_ACCESS_TOKEN: token } = syntheticStorageCredentials;
const configuration = () => ({ BACKUP_STORAGE_ENDPOINT: endpoint, ...syntheticStorageCredentials, BACKUP_STORAGE_BUCKET: bucket,
  BACKUP_STORAGE_PREFIX: 'database-backups', BACKUP_ENVIRONMENT: 'staging', ATTACHMENT_BUCKET: 'card-attachments',
  PBI036_STORAGE_PROJECT_APPROVAL_REF: 'synthetic-project-approval', PBI036_STORAGE_CREDENTIAL_APPROVAL_REF: 'synthetic-read-only-approval',
  PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF: 'synthetic-private-bucket-approval', PBI036_STORAGE_SECURE_DELIVERY_REF: 'synthetic-secret-manager-ref',
  PBI036_STORAGE_NETWORK_APPROVAL_REF: 'synthetic-explicit-network-approval', PBI036_PREFLIGHT_PG_BIN: 'synthetic-bin' });
function fixture() {
  const bytes = Buffer.from('PGDMP synthetic archive');
  const manifest = { schemaVersion: 1, key: key(), archiveBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' };
  const state = { public: false, status: 200, listed: [key(), key() + '.verified.json'], manifest: manifest as unknown,
    headSize: bytes.length, bytes, archiveGets: [] as string[] };
  const network = vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (state.status !== 200) return new Response('synthetic secret server error', { status: state.status });
    if (path === `/storage/v1/bucket/${bucket}`) return Response.json({ public: state.public });
    if (path === `/storage/v1/object/list/${bucket}`) return Response.json(state.listed.map(name => ({ name: name.slice(prefix.length) })));
    if (path.endsWith('.verified.json')) return Response.json(state.manifest);
    if (init?.method === 'HEAD') return new Response(null, { headers: { 'content-length': String(state.headSize) } });
    state.archiveGets.push(path);
    return new Response(new Uint8Array(state.bytes));
  });
  const inspect = vi.fn(async (_bytes: Buffer, _bin: string) => {});
  const run = (env: NodeJS.ProcessEnv = configuration(), read = true) => storagePreflight(env, { read, fetcher: network, inspect, sleep: async () => {} });
  return { state, network, inspect, run };
}
it.each([
  ['BACKUP_STORAGE_BUCKET', 'card-attachments'], ['BACKUP_STORAGE_PREFIX', 'database-backups/staging'],
  ['BACKUP_ENVIRONMENT', 'prod'], ['BACKUP_STORAGE_ENDPOINT', 'http://uqmlelsmgadoxhnxgcck.supabase.co'],
  ['BACKUP_STORAGE_ENDPOINT', 'https://other.supabase.co'], ['BACKUP_STORAGE_ENDPOINT', endpoint + '/?signed=synthetic'],
  ['PBI036_STORAGE_PUBLISHABLE_KEY', ''], ['PBI036_STORAGE_ACCESS_TOKEN', ''],
  ['PBI036_STORAGE_ACCESS_TOKEN', syntheticStorageToken({ role: 'service_role' })], ['ATTACHMENT_BUCKET', bucket],
])('rejects invalid source configuration %s (%#) before any HTTP', async (name, value) => {
  const f = fixture();
  expect((await f.run({ ...configuration(), [name]: value })).status).toBe('BLOCKED');
  expect(f.network).not.toHaveBeenCalled(); expect(f.inspect).not.toHaveBeenCalled();
});
it.each(['PBI036_STORAGE_PROJECT_APPROVAL_REF', 'PBI036_STORAGE_CREDENTIAL_APPROVAL_REF',
  'PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF', 'PBI036_STORAGE_SECURE_DELIVERY_REF', 'PBI036_STORAGE_NETWORK_APPROVAL_REF'])
('blocks missing operator evidence %s without probing credentials', async name => {
  const f = fixture();
  expect((await f.run({ ...configuration(), [name]: undefined })).status).toBe('BLOCKED');
  expect(f.network).not.toHaveBeenCalled();
});
it('offline readiness never connects, downloads or inspects an archive', async () => {
  const f = fixture();
  expect(await f.run({ ...configuration(), PBI036_STORAGE_NETWORK_APPROVAL_REF: undefined }, false)).toMatchObject({ status: 'READY_FOR_REAL_STORAGE_PREFLIGHT' });
  expect(f.network).not.toHaveBeenCalled(); expect(f.inspect).not.toHaveBeenCalled();
});
it('uses only the dedicated allowlist, without touching DB properties or inheriting attachment credentials', () => {
  const input = { ...configuration(), DATABASE_URL: 'synthetic-db-secret', AUTH_TEST_DATABASE_URL: 'synthetic-db-secret',
    BACKUP_DB_URL: 'synthetic-db-secret', AUTH_ALLOW_SHARED_DB: 'true', NODE_OPTIONS: '--import dotenv/config', SUPABASE_SERVICE_ROLE_KEY: token,
    BACKUP_STORAGE_TOKEN: 'synthetic-legacy-token' };
  for (const name of ['DATABASE_URL', 'AUTH_TEST_DATABASE_URL', 'BACKUP_DB_URL']) Object.defineProperty(input, name, { get: () => { throw new Error('DB configuration accessed'); } });
  const env = preflightEnvironment(input);
  expect(env).toMatchObject(configuration()); expect(Object.keys(env)).not.toContain('DATABASE_URL');
  expect(env.NODE_OPTIONS).toBeUndefined(); expect(env.SUPABASE_SERVICE_ROLE_KEY).toBeUndefined();
  expect(env.BACKUP_STORAGE_TOKEN).toBeUndefined();
});
it('verifies private bucket, manifest, bytes and checksum using distinct Storage headers', async () => {
  const f = fixture(); expect(await f.run()).toMatchObject({ status: 'PASS', code: 'ARCHIVE_VERIFIED' });
  expect(f.inspect).toHaveBeenCalledWith(f.state.bytes, 'synthetic-bin');
  expect(f.state.archiveGets).toHaveLength(1);
  for (const [input, init] of f.network.mock.calls) {
    const url = new URL(String(input)); const method = init?.method ?? 'GET';
    expect(url.origin).toBe(endpoint); expect(['GET', 'HEAD', 'POST']).toContain(method);
    expect(init?.redirect).toBe('error');
    if (method === 'POST') { expect(url.pathname).toBe(`/storage/v1/object/list/${bucket}`); expect(JSON.parse(String(init?.body)).prefix).toBe(prefix); }
    const headers = new Headers(init?.headers);
    expect(headers.get('apikey')).toBe(publishableKey);
    expect(headers.get('authorization')).toBe(`Bearer ${token}`);
    expect(method).not.toBe('DELETE');
  }
});
it('rejects a public bucket before listing', async () => {
  const f = fixture(); f.state.public = true;
  expect((await f.run()).code).toBe('PRIVATE_BUCKET_REQUIRED'); expect(f.network).toHaveBeenCalledTimes(1);
});
it.each([401, 403])('stops on HTTP %i without retry or leaked response body', async status => {
  const f = fixture(); f.state.status = status;
  expect(await f.run()).toMatchObject({ status: 'FAIL', code: `HTTP_${status}` });
  expect(f.network).toHaveBeenCalledTimes(1); expect(f.inspect).not.toHaveBeenCalled();
});
it.each([{ listed: [] }, { listed: [key()] }])('rejects absent/unverified backups (%#)', async ({ listed }) => {
  const f = fixture(); f.state.listed = listed;
  expect((await f.run()).code).toBe('NO_BACKUP'); expect(f.state.archiveGets).toHaveLength(0);
});
it.each([null, {}, { schemaVersion: 2 }, 'malformed'])('rejects missing/invalid manifest (%#)', async manifest => {
  const f = fixture(); f.state.manifest = manifest;
  expect((await f.run()).status).toBe('FAIL'); expect(f.state.archiveGets).toHaveLength(0);
});
it('rejects missing manifest HTTP 404 without download', async () => {
  const f = fixture(); f.network.mockImplementation(async (input) => String(input).endsWith('.verified.json')
    ? new Response(null, { status: 404 }) : String(input).includes('/object/list/')
      ? Response.json(f.state.listed.map(k => ({ name: k.slice(prefix.length) }))) : Response.json({ public: false }));
  expect((await f.run()).code).toBe('HTTP_404'); expect(f.inspect).not.toHaveBeenCalled();
});
it.each(['size', 'checksum', 'format', 'structure'] as const)('fails closed on archive %s', async failure => {
  const f = fixture();
  if (failure === 'size') f.state.headSize++;
  if (failure === 'checksum') f.state.bytes = Buffer.from('PGDMP corrupted archive');
  if (failure === 'format') {
    f.state.bytes = Buffer.from('INVALID custom archive');
    f.state.manifest = { ...(f.state.manifest as object), archiveBytes: f.state.bytes.length, sha256: createHash('sha256').update(f.state.bytes).digest('hex') };
    f.state.headSize = f.state.bytes.length;
  }
  if (failure === 'structure') f.inspect.mockRejectedValue(new Error('synthetic private pg stderr'));
  expect((await f.run()).status).toBe('FAIL');
});
it('selects numeric newest verified key and never falls back after its checksum fails', async () => {
  const f = fixture(); f.state.listed = [key('9'), key('9') + '.verified.json', key(), key() + '.verified.json'];
  f.network.mockImplementation(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.includes('/bucket/')) return Response.json({ public: false });
    if (path.includes('/object/list/')) return Response.json(f.state.listed.map(k => ({ name: k.slice(prefix.length) })));
    if (path.endsWith('.verified.json')) return Response.json({ ...(f.state.manifest as object), key: path.includes('_run-9_') ? key('9') : key() });
    if (init?.method === 'HEAD') return new Response(null, { headers: { 'content-length': String(f.state.bytes.length) } });
    f.state.archiveGets.push(path); return new Response(new Uint8Array(Buffer.alloc(f.state.bytes.length)));
  });
  expect((await f.run()).status).toBe('FAIL');
  expect(f.state.archiveGets).toEqual([`/storage/v1/object/authenticated/${bucket}/${key()}`]);
});
it.each([
  ['DELETE', `/storage/v1/object/${bucket}`, undefined], ['POST', `/storage/v1/object/${bucket}/file`, undefined],
  ['PUT', `/storage/v1/object/${bucket}/file`, undefined], ['PATCH', `/storage/v1/object/${bucket}/file`, undefined],
  ['POST', `/storage/v1/object/list/${bucket}`, JSON.stringify({ prefix: 'database-backups/prod/', limit: 100, offset: 0 })],
  ['GET', `/storage/v1/object/authenticated/${bucket}/database-backups/prod/file.dump`, undefined],
  ['GET', `/storage/v1/object/authenticated/${bucket}/${prefix}../foreign.dump`, undefined],
  ['GET', `/storage/v1/bucket/${bucket}?signed=synthetic`, undefined],
])('transport rejects nonallowlisted method/path/body (%#)', async (method, path, body) => {
  const network = vi.fn<typeof fetch>();
  const guarded = guardedStorageFetch(network);
  await expect(guarded(endpoint + path, { method, body })).rejects.toThrow('STORAGE_READ_ONLY');
  expect(network).not.toHaveBeenCalled();
});
it('redacts credentials, URLs, response bodies and evidence refs from every error report', async () => {
  const f = fixture(); f.network.mockRejectedValue(new Error(`${token} ${publishableKey} ${endpoint}?signed=secret archive private content`));
  const report = JSON.stringify(await f.run());
  for (const secret of [token, publishableKey, endpoint, 'signed', 'private content', 'synthetic-project-approval']) expect(report).not.toContain(secret);
});
it.each(['raw synthetic credential', JSON.stringify({ status: 'PASS', code: 'ARCHIVE_VERIFIED', token }),
  JSON.stringify({ status: 'PASS', code: token })])('drops malformed or secret-bearing child output (%#)', output => {
  expect(preflightChildReport(output)).toEqual({ status: 'FAIL', code: 'PROCESS_FAILED' });
});
it('passes only approved extension diagnostics across the isolated subprocess boundary', async () => {
  const f = fixture();
  f.inspect.mockRejectedValue(new UnsupportedArchiveExtensions());
  const result = await f.run();
  const expected = { status: 'FAIL', code: 'EXTENSION_UNSUPPORTED', unsupportedExtensions: [],
    hasUnrecognizedExtensions: true };
  expect(result).toEqual(expected);
  expect(preflightChildReport(JSON.stringify(result))).toEqual(expected);
  expect(preflightChildReport(JSON.stringify({ ...expected, unsupportedExtensions: ['synthetic-secret'] })))
    .toEqual({ status: 'FAIL', code: 'PROCESS_FAILED' });
});
it('blocks tokens supplied only through legacy backup or attachment configuration', async () => {
  const f = fixture();
  expect((await f.run({ ...configuration(), PBI036_STORAGE_ACCESS_TOKEN: undefined, BACKUP_STORAGE_TOKEN: token,
    SUPABASE_SERVICE_ROLE_KEY: token })).status).toBe('BLOCKED');
  expect(f.network).not.toHaveBeenCalled();
});
it('rejects unexpected object paths returned by Storage listing without reading them', async () => {
  const f = fixture(); f.state.listed = [prefix + '../prod/foreign.dump'];
  expect((await f.run()).code).toBe('LIST_INVALID'); expect(f.state.archiveGets).toHaveLength(0);
});
it('does not follow redirects', async () => {
  const f = fixture(); f.state.status = 302;
  expect((await f.run()).code).toBe('HTTP_302'); expect(f.network).toHaveBeenCalledTimes(1);
});
it('enforces response size bounds before downloading oversized objects', async () => {
  const f = fixture(); f.state.headSize = 256 * 1024 * 1024 + 1;
  expect((await f.run()).code).toBe('STORAGE_SIZE_LIMIT'); expect(f.state.archiveGets).toHaveLength(0);
});
it('fails on a corrupt marker instead of choosing an older verified backup', async () => {
  const f = fixture(); f.state.listed.push(key('9'), key('9') + '.verified.json'); f.state.manifest = {};
  expect((await f.run()).code).toBe('MARKER_INVALID'); expect(f.state.archiveGets).toHaveLength(0);
});
it('revalidates a manifest that changes after discovery before downloading any archive', async () => {
  const f = fixture(); let reads = 0;
  const original = f.network.getMockImplementation()!;
  f.network.mockImplementation(async (input, init) => {
    if (String(input).endsWith('.verified.json') && ++reads === 2) return Response.json({});
    return original(input, init);
  });
  expect((await f.run()).code).toBe('MARKER_INVALID'); expect(f.state.archiveGets).toHaveLength(0);
});
it('limits streamed metadata without relying on Content-Length', async () => {
  const network = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(64 * 1024 + 1)));
  await expect(guardedStorageFetch(network)(`${endpoint}/storage/v1/bucket/${bucket}`)).rejects.toThrow('STORAGE_SIZE_LIMIT');
  expect(network).toHaveBeenCalledTimes(1);
});
it('rejects write/override headers even on a read route before any network call', async () => {
  const network = vi.fn<typeof fetch>();
  await expect(guardedStorageFetch(network)(`${endpoint}/storage/v1/bucket/${bucket}`, { headers: { 'x-upsert': 'true' } })).rejects.toThrow('STORAGE_READ_ONLY');
  expect(network).not.toHaveBeenCalled();
});
it('reports the exact checksum mismatch without inspecting or falling back', async () => {
  const f = fixture(); f.state.bytes = Buffer.alloc(f.state.bytes.length);
  expect((await f.run()).code).toBe('ARCHIVE_CHECKSUM'); expect(f.inspect).not.toHaveBeenCalled();
});
