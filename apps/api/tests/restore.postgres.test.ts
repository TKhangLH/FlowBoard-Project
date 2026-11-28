import { beforeAll, afterAll, expect, it } from 'vitest';
import pg from 'pg';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { PostgresBackup } from '../src/backup/pg.js';
import { SupabaseBackupStorage } from '../src/backup/storage.js';
import { PostgresRestore } from '../src/restore/pg.js';
import { apiSmoke } from '../src/restore/smoke.js';
import { runRestore } from '../src/restore/runner.js';
import { readRestoreEvidence } from '../src/restore/drill-report.js';
import { storageConfiguration, isolatedEnvironment } from '../src/restore/config.js';
import { storagePreflight } from '../src/restore/storage-preflight.js';
import { createPasswords } from '../src/password.js';
import { config } from './helpers.js';
import { syntheticStorageCredentials } from './restore.storage-fixture.js';
const enabled = process.env.PBI036_ALLOW_DISPOSABLE === 'true';
const withVault = process.env.PBI036_TEST_VAULT === 'true';
const test = enabled ? it : it.skip;
let source: pg.Pool; let restore: PostgresRestore; let uri: string; let directory: string; let id: string;
const password = randomBytes(24).toString('base64'); const email = 'restore@example.invalid';
const storageEnv = {
  BACKUP_STORAGE_ENDPOINT: 'https://uqmlelsmgadoxhnxgcck.supabase.co', BACKUP_STORAGE_BUCKET: 'flowboard-db-backups',
  BACKUP_STORAGE_PREFIX: 'database-backups', BACKUP_ENVIRONMENT: 'staging', ATTACHMENT_BUCKET: 'attachments',
  ...syntheticStorageCredentials,
};
const key = 'database-backups/staging/flowboard_staging_2026-11-25T02-17-00Z_run-10_attempt-1.dump';
const objects = new Map<string, Buffer>();
const fetcher: typeof fetch = async (input, options) => {
  const headers = new Headers(options?.headers);
  expect(headers.get('apikey')).toBe(syntheticStorageCredentials.PBI036_STORAGE_PUBLISHABLE_KEY);
  expect(headers.get('authorization')).toBe(`Bearer ${syntheticStorageCredentials.PBI036_STORAGE_ACCESS_TOKEN}`);
  const path = new URL(String(input)).pathname.replace('/storage/v1/', '');
  if (path === 'bucket/flowboard-db-backups') return Response.json({ public: false });
  if (path === 'object/list/flowboard-db-backups') {
    const body = JSON.parse(String(options?.body));
    return Response.json([...objects.keys()].sort().slice(body.offset, body.offset + body.limit).map(k => ({ name: k.slice(body.prefix.length) })));
  }
  if (options?.method && options.method !== 'HEAD') throw new Error('Storage writes prohibited');
  const bytes = objects.get(path.replace('object/authenticated/flowboard-db-backups/', ''));
  return bytes ? new Response(options?.method === 'HEAD' ? null : new Uint8Array(bytes), { headers: { 'content-length': String(bytes.length) } }) : new Response(null, { status: 404 });
};
beforeAll(async () => {
  if (!enabled) return;
  id = process.env.PBI036_DISPOSABLE_ID!;
  const sourceUri = process.env.PBI036_TEST_DATABASE_URL!;
  const parsed = new URL(sourceUri);
  if (!/^[a-f0-9]{32}$/.test(id) || parsed.hostname !== '127.0.0.1' || parsed.username !== 'flowboard_disposable'
    || parsed.pathname !== `/flowboard_test_pbi036_${id}`) throw new Error('Disposable source required');
  source = new pg.Pool({ connectionString: sourceUri });
  const identity = (await source.query("SELECT current_setting('cluster_name') AS cluster, current_setting('data_directory') AS directory")).rows[0];
  expect(identity.cluster).toBe(`flowboard_pbi036_${id}`);
  expect((await realpath(identity.directory)).toLowerCase()).toBe((await realpath(process.env.PBI036_DATA_DIRECTORY!)).toLowerCase());
  if (withVault) {
    await source.query(`CREATE SCHEMA extensions;
      CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions VERSION '1.11';
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions VERSION '1.3';
      CREATE EXTENSION unaccent WITH SCHEMA extensions VERSION '1.1';
      CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions VERSION '1.1';
      CREATE EXTENSION supabase_vault VERSION '0.3.1';`);
    await source.query('SELECT vault.create_secret($1, $2)', ['synthetic-vault-fixture', 'pbi036-fixture']);
  }
  await migrate(drizzle(source), { migrationsFolder: './drizzle' });
  await source.query(await readFile(new URL('../drizzle/0008_password_reset.sql', import.meta.url), 'utf8'));
  await source.query(await readFile(new URL('../drizzle/0010_user_profile_avatar.sql', import.meta.url), 'utf8'));
  const user = randomUUID(), workspace = randomUUID(), board = randomUUID(), list = randomUUID();
  const hash = await (await createPasswords(config().argon2)).hash(password);
  await source.query('INSERT INTO users(id,full_name,email,password_hash) VALUES ($1,$2,$3,$4)', [user, 'Synthetic Restore', email, hash]);
  await source.query('INSERT INTO workspaces(id,name,slug,owner_id) VALUES ($1,$2,$3,$4)', [workspace,'Synthetic','synthetic',user]);
  // This membership must be present in the source archive, never added after restore.
  await source.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ($1,$2,$3)', [workspace,user,'OWNER']);
  await source.query('INSERT INTO boards(id,workspace_id,name) VALUES ($1,$2,$3)', [board,workspace,'Synthetic']);
  await source.query('INSERT INTO lists(id,board_id,title) VALUES ($1,$2,$3)', [list,board,'Synthetic']);
  await source.query('INSERT INTO cards(list_id,title,position) VALUES ($1,$2,$3)', [list,'Synthetic','a']);
  const dbname = `flowboard_restore_${id}`;
  await source.query(`CREATE DATABASE ${dbname}`);
  await source.query(`COMMENT ON DATABASE ${dbname} IS 'pbi036:${id}'`);
  parsed.pathname = '/' + dbname; uri = parsed.toString();
  restore = new PostgresRestore(uri, id, process.env.PBI036_DATA_DIRECTORY!, process.env.PBI036_PG_BIN);
  const root = await realpath(tmpdir()); directory = await mkdtemp(join(root, 'flowboard-restore-fixture-'));
  const path = join(directory, 'archive.dump');
  const backup = new PostgresBackup(sourceUri, process.env.PBI036_PG_BIN);
  await backup.precheck(); await backup.dump(path);
  const bytes = await readFile(path);
  objects.set(key, bytes);
  objects.set(key + '.verified.json', Buffer.from(JSON.stringify({ schemaVersion: 1, key, archiveBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' })));
}, 60000);
afterAll(async () => {
  await restore?.close(); await source?.end();
  if (directory) {
    if (await realpath(directory) !== directory || dirname(directory) !== await realpath(tmpdir())) throw new Error('Cleanup scope');
    await rm(directory, { recursive: true });
  }
});
test('reports a PostgreSQL role failure without exposing the role name or restoring partial data', async () => {
  const role = 'pbi036_fixture_role_only_in_source';
  const path = join(directory, 'missing-role.dump');
  await source.query(`CREATE ROLE ${role}; CREATE POLICY fixture_policy ON public.users TO ${role} USING (true)`);
  try {
    const backup = new PostgresBackup(process.env.PBI036_TEST_DATABASE_URL!, process.env.PBI036_PG_BIN);
    await backup.dump(path);
  } finally {
    await source.query(`DROP POLICY fixture_policy ON public.users; DROP ROLE ${role}`);
  }
  const bytes = await readFile(path);
  const storage = {
    initialize: async () => {},
    verifiedKeys: async () => [key],
    readManifest: async () => ({ schemaVersion: 1, key, archiveBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'), archiveFormat: 'pg_dump-custom', encrypted: false, status: 'verified' }),
    download: async () => bytes,
  };
  const backupSource = storageConfiguration(storageEnv).source;
  const report = await runRestore(backupSource, storage, restore, async () => {
    throw new Error('API should not run after restore fails');
  });
  const json = JSON.stringify(report);
  expect(readRestoreEvidence(json, backupSource)).toMatchObject({
    status: 'FAIL', code: 'RESTORE_COMMAND_FAILED', stage: 'RESTORE', postgresError: 'MISSING_ROLE',
  });
  expect(json).not.toContain(role);
  expect(json).not.toContain('fixture_policy');
  await expect(restore.guard()).resolves.toBeUndefined();
}, 20000);

test('TC11/17/22/26–28/30 restore downloaded PBI004 bytes and use real HTTP API/auth', async () => {
  const preflight = await storagePreflight({
    ...storageEnv, PBI036_PREFLIGHT_PG_BIN: process.env.PBI036_PG_BIN,
    PBI036_STORAGE_PROJECT_APPROVAL_REF: 'fixture', PBI036_STORAGE_CREDENTIAL_APPROVAL_REF: 'fixture',
    PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF: 'fixture', PBI036_STORAGE_SECURE_DELIVERY_REF: 'fixture',
    PBI036_STORAGE_NETWORK_APPROVAL_REF: 'fixture',
  }, { read: true, fetcher });
  expect(preflight).toEqual({ status: 'PASS', code: 'ARCHIVE_VERIFIED' });
  const { endpoint, bucket, credentials, source } = storageConfiguration(isolatedEnvironment(storageEnv, true));
  const storage = new SupabaseBackupStorage(endpoint, credentials, bucket, source.prefix, source.environment, fetcher);
  const report = await runRestore(source, storage, restore, apiSmoke(restore.pool, uri, { email, password }));
  console.log(JSON.stringify({ evidence: 'SYNTHETIC_STORAGE_ONLY', ...report }));
  expect(report.status).toBe('PASS');
  expect(report.tables?.every(t => t.expected === 1 && t.actual === 1 && t.status === 'PASS')).toBe(true);
  expect(readRestoreEvidence(JSON.stringify(report), source)).toMatchObject({
    status: 'PASS', backupKey: key, restoreDurationMs: expect.any(Number),
    smoke: { health: 'PASS', login: 'PASS', profile: 'PASS', business: 'PASS' },
  });
  if (withVault) {
    const { rows } = await restore.pool.query(`SELECT
      (SELECT count(*) >= 0 FROM extensions.pg_stat_statements) AS pgstats,
      octet_length(extensions.digest('synthetic', 'sha256')) = 32 AS pgcrypto,
      extensions.unaccent(U&'caf\\00e9') = 'cafe' AS unaccent,
      extensions.uuid_generate_v4() IS NOT NULL AS uuid,
      EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'pbi036-fixture'
        AND decrypted_secret = $1 AND secret <> decrypted_secret) AS vault`, ['synthetic-vault-fixture']);
    expect(rows[0]).toEqual({ pgstats: true, pgcrypto: true, unaccent: true, uuid: true, vault: true });
  }
});
test('TC14 refuses populated actual destination', async () => { await expect(restore.guard()).rejects.toThrow('DESTINATION_NOT_EMPTY'); });
test('AC03 reads restored workspace through the real authenticated business API', async () => {
  const result = await apiSmoke(restore.pool, uri, { email, password })();
  expect(result).toMatchObject({ status: 'PASS', health: 'PASS', login: 'PASS', profile: 'PASS', business: 'PASS' });
});
test('AC03 cannot claim business verification when the restored user has no accessible workspace', async () => {
  // This negative test alters only the disposable fixture and restores membership afterwards.
  const userId = (await restore.pool.query('SELECT id FROM users WHERE email=$1', [email])).rows[0].id;
  const memberships = (await restore.pool.query('DELETE FROM workspace_members WHERE user_id=$1 RETURNING workspace_id,user_id,role', [userId])).rows;
  try {
    const result = await apiSmoke(restore.pool, uri, { email, password })();
    expect(result.status).toBe('BLOCKED');
    expect(result.business).toBe('BLOCKED');
  } finally {
    for (const member of memberships) await restore.pool.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ($1,$2,$3)', [member.workspace_id,member.user_id,member.role]);
  }
});
test('TC15 rejects a wrong actual cluster identity', async () => {
  const wrong = new PostgresRestore(uri, id, process.env.PBI036_DATA_DIRECTORY!, process.env.PBI036_PG_BIN);
  await source.query(`COMMENT ON DATABASE flowboard_restore_${id} IS 'wrong'`);
  try { await expect(wrong.guard()).rejects.toThrow('UNSAFE_DESTINATION'); }
  finally { await wrong.close(); await source.query(`COMMENT ON DATABASE flowboard_restore_${id} IS 'pbi036:${id}'`); }
});
test('TC20 unreachable loopback is rejected', async () => {
  const url = new URL(uri); url.port = '1';
  const unreachable = new PostgresRestore(url.toString(), id, process.env.PBI036_DATA_DIRECTORY!, process.env.PBI036_PG_BIN);
  try { await expect(unreachable.guard()).rejects.toThrow('DESTINATION_UNAVAILABLE'); } finally { await unreachable.close(); }
});
test('TC09 real pg_restore rejects corrupt archive', async () => {
  const path = join(directory, 'corrupt.dump'); await writeFile(path, 'PGDMP corrupt');
  await expect(restore.inspect(path)).rejects.toThrow('RESTORE_COMMAND_FAILED');
});
