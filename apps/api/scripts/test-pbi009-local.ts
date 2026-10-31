import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { requireDisposableBoardDatabase } from '../tests/disposable-db-guard.js';

// No dotenv, DATABASE_URL, inherited PG settings, or existing local cluster.
// Each run gets a new data directory, random loopback port/database and marker.
const exec = promisify(execFile);
const bin = process.argv[2] ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = (name: string) => join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
const childEnv: NodeJS.ProcessEnv = {};
for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
  if (process.env[key]) childEnv[key] = process.env[key];
}
async function main() {
  // Re-exec before importing pg or creating any client: pg's connection defaults
  // otherwise consult inherited PG* variables even with a mostly explicit config.
  if (!process.argv.includes('--isolated-child')) {
    try {
      const result = await exec(process.execPath, [process.argv[1], bin, '--isolated-child'],
        { env: childEnv, windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 });
      process.stdout.write(result.stdout); process.stderr.write(result.stderr);
    } catch (error) {
      const child = error as { stdout?: string; stderr?: string };
      process.stdout.write(child.stdout ?? ''); process.stderr.write(child.stderr ?? ''); process.exitCode = 1;
    }
    return;
  }
  const { default: pg } = await import('pg');
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, 'flowboard-pbi009-'));
  const data = join(directory, 'data');
  const runId = randomUUID().replaceAll('-', '');
  let started = false;
  let initialized = false;
  let maintenance: Pool | undefined;
  let testPool: Pool | undefined;
  let stage = 'initdb';
  async function freePort() {
    const server = createServer();
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Loopback port allocation failed');
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    return address.port;
  }
  try {
    await exec(executable('initdb'), ['-D', data, '--username=flowboard_disposable', '--auth=trust', '--no-locale', '--encoding=UTF8'],
      { env: childEnv, windowsHide: true, timeout: 60000 });
    initialized = true;
    stage = 'pg_ctl start';
    const port = await freePort();
    await exec(executable('pg_ctl'), ['-D', data, '-l', join(directory, 'server.log'), '-w', '-t', '15', 'start',
      '-o', `-h 127.0.0.1 -p ${port} -c max_connections=20`], { env: childEnv, windowsHide: true, timeout: 20000 });
    started = true;
    stage = 'cluster identity';
    maintenance = new pg.Pool({ host: '127.0.0.1', port, database: 'postgres', user: 'flowboard_disposable',
      password: '', ssl: false, connectionTimeoutMillis: 3000 });
    const actual = (await maintenance.query("SELECT current_setting('data_directory') AS directory")).rows[0].directory;
    if ((await realpath(actual)).toLowerCase() !== (await realpath(data)).toLowerCase()) throw new Error('Disposable cluster identity mismatch');
    const database = `flowboard_test_pbi009_${runId}`;
    await maintenance.query(`CREATE DATABASE ${database}`);
    stage = 'disposable marker';
    const connectionString = `postgresql://flowboard_disposable@127.0.0.1:${port}/${database}`;
    const guardedEnv = { ...childEnv, NODE_ENV: 'test', PBI009_ALLOW_DISPOSABLE: 'true',
      PBI009_DISPOSABLE_ID: runId, PBI009_TEST_DATABASE_URL: connectionString };
    requireDisposableBoardDatabase(guardedEnv);
    testPool = new pg.Pool({ connectionString, ssl: false, connectionTimeoutMillis: 3000 });
    await testPool.query('CREATE TABLE pbi009_disposable_marker (run_id text PRIMARY KEY)');
    await testPool.query('INSERT INTO pbi009_disposable_marker VALUES ($1)', [runId]);
    await testPool.end(); testPool = undefined;
    const version = (await maintenance.query('SHOW server_version')).rows[0].server_version;
    console.log(`PBI-009 disposable PostgreSQL ${version}; loopback guard and cluster identity verified.`);
    const require = createRequire(import.meta.url);
    const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
    stage = 'vitest';
    const result = await exec(process.execPath, [vitest, 'run', 'tests/pbi009-postgres.test.ts'],
      { env: guardedEnv, windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 });
    process.stdout.write(result.stdout); process.stderr.write(result.stderr);
  } catch (error) {
    // Child test output contains only synthetic data; never dump the child env or URL.
    const child = error as { stdout?: string; stderr?: string; code?: string | number };
    if (started && child.stdout?.includes('RUN ')) { process.stdout.write(child.stdout); process.stderr.write(child.stderr ?? ''); }
    if (stage === 'pg_ctl start') { process.stdout.write(child.stdout ?? ''); process.stderr.write(child.stderr ?? ''); }
    const code = /^[A-Z0-9_-]+$/i.test(String(child.code)) ? String(child.code) : 'withheld';
    console.error(`PBI-009 disposable verification failed at ${stage} (code ${code}); no external configuration was used.`);
    process.exitCode = 1;
  } finally {
    await testPool?.end(); await maintenance?.end();
    let stopped = !initialized;
    if (initialized) {
      try {
        await exec(executable('pg_ctl'), ['-D', data, '-m', 'immediate', '-w', '-t', '15', 'stop'],
          { env: childEnv, windowsHide: true, timeout: 20000 });
        stopped = true;
      } catch {
        // A failed startup without a PID file left only the directory initdb created.
        try { await stat(join(data, 'postmaster.pid')); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') stopped = true; }
        if (!stopped) { console.error('Disposable cluster cleanup needs attention (temporary directory retained).'); process.exitCode = 1; }
      }
    }
    // Resolve/check the sole directory created by this process before recursive removal.
    const actualDirectory = await realpath(directory);
    const within = relative(temporaryRoot, actualDirectory);
    if (stopped && within.startsWith('flowboard-pbi009-') && !within.includes('..') && !isAbsolute(within) && dirname(actualDirectory) === temporaryRoot) {
      await rm(actualDirectory, { recursive: true });
      console.log('Disposable cluster stopped and its temporary directory removed.');
    }
  }
}
await main();
