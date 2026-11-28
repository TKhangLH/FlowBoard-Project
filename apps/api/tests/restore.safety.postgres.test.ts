import { beforeAll, afterAll, expect, it } from 'vitest';
import pg from 'pg';
import { PostgresRestore } from '../src/restore/pg.js';
import { verifyClusterProcess } from '../src/restore/identity.js';
import { realpath } from 'node:fs/promises';

const test = process.env.PBI036_ALLOW_DISPOSABLE === 'true' ? it : it.skip;
let source: pg.Pool | undefined, target: PostgresRestore | undefined;
let id: string, uri: string, data: string, bin: string;
beforeAll(async () => {
  if (process.env.PBI036_ALLOW_DISPOSABLE !== 'true') return;
  id = process.env.PBI036_DISPOSABLE_ID!;
  data = process.env.PBI036_DATA_DIRECTORY!;
  bin = process.env.PBI036_PG_BIN!;
  const url = new URL(process.env.PBI036_TEST_DATABASE_URL!);
  if (!/^[a-f0-9]{32}$/.test(id) || url.hostname !== '127.0.0.1' || !url.port || url.port === '55432'
    || url.username !== 'flowboard_disposable' || url.pathname !== `/flowboard_test_pbi036_${id}` || url.search || url.hash) throw new Error('UNSAFE_DESTINATION');
  await verifyClusterProcess(data, bin, Number(url.port));
  source = new pg.Pool({ connectionString: url.toString(), connectionTimeoutMillis: 3000 });
  const row = (await source.query(`SELECT current_setting('cluster_name') AS cluster, current_setting('data_directory') AS directory`)).rows[0];
  if (row.cluster !== `flowboard_pbi036_${id}` || (await realpath(row.directory)).toLowerCase() !== (await realpath(data)).toLowerCase()) throw new Error('UNSAFE_DESTINATION');
  await source.query(`CREATE DATABASE flowboard_restore_${id}`);
  await source.query(`COMMENT ON DATABASE flowboard_restore_${id} IS 'pbi036:${id}'`);
  url.pathname = `/flowboard_restore_${id}`; uri = url.toString();
  target = new PostgresRestore(uri, id, data, bin);
});
afterAll(async () => { await target?.close(); await source?.end(); });

test('verifies PostgreSQL 18 process, directory, loopback listener and empty target', async () => {
  await expect(target!.guard()).resolves.toBeUndefined();
});
test('refuses an unknown database marker without restoring', async () => {
  await source!.query(`COMMENT ON DATABASE flowboard_restore_${id} IS 'unverified'`);
  try { await expect(target!.guard()).rejects.toThrow('UNSAFE_DESTINATION'); }
  finally { await source!.query(`COMMENT ON DATABASE flowboard_restore_${id} IS 'pbi036:${id}'`); }
});
test.each([
  ['CREATE TABLE public.safety_fixture(id integer)', 'DROP TABLE public.safety_fixture'],
  ['CREATE SCHEMA safety_fixture', 'DROP SCHEMA safety_fixture'],
  ["CREATE FUNCTION public.safety_fixture() RETURNS integer LANGUAGE SQL AS 'SELECT 1'", 'DROP FUNCTION public.safety_fixture()'],
  ["CREATE TYPE public.safety_fixture AS ENUM ('synthetic')", 'DROP TYPE public.safety_fixture'],
])('refuses nonempty destination (%#)', async (create, cleanup) => {
  await target!.pool.query(create);
  try { await expect(target!.restore('never-opened.dump')).rejects.toThrow('DESTINATION_NOT_EMPTY'); }
  finally { await target!.pool.query(cleanup); }
});
test('refuses a data directory without verified cluster process', async () => {
  const wrong = new PostgresRestore(uri, id, data + '-unverified', bin);
  try { await expect(wrong.guard()).rejects.toThrow(); } finally { await wrong.close(); }
});
test('empty target remains empty after all rejected operations', async () => {
  await expect(target!.guard()).resolves.toBeUndefined();
});
