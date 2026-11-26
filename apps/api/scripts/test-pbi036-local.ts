import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, isAbsolute } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { isolatedEnvironment, storageConfiguration, childOutput } from '../src/restore/config.js';
import { verifyClusterProcess } from '../src/restore/identity.js';


const exec = promisify(execFile);
const storageDrill = process.argv.includes('--storage-drill');
const safetyOnly = process.argv.includes('--safety-only');
const bin = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? (process.platform === 'win32'
  ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = (name: string) => join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
// Never inherit database configuration, credentials or dotenv options.
const childEnv = isolatedEnvironment(process.env, storageDrill);

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (!address || typeof address === 'string' || address.port === 55432) throw new Error('Loopback port allocation failed');
  return address.port;
}

async function main() {
  if (!process.argv.includes('--isolated-child')) {
    try {
      if (storageDrill && safetyOnly) throw new Error('Conflicting modes');
      if (storageDrill) storageConfiguration(childEnv);
      await exec(process.execPath, [process.argv[1], bin, '--isolated-child', ...(storageDrill ? ['--storage-drill'] : []), ...(safetyOnly ? ['--safety-only'] : [])], {
        env: childEnv, windowsHide: true, timeout: storageDrill ? 1200000 : 240000, maxBuffer: 2 * 1024 * 1024,
      });
      console.log(`PBI-036 ${safetyOnly ? 'safety integration' : storageDrill ? 'storage drill' : 'fixture integration'} PASS; isolated cluster cleanup verified.`);
    } catch (error) {
      const child = error as { stdout?: string; stderr?: string };
      console.log(JSON.stringify(childOutput(child.stdout ?? '') ?? { status: 'FAIL', code: 'ISOLATED_RUN_FAILED' }));
      process.exitCode = 1;
    }
    return;
  }

  const { default: pg } = await import('pg');
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, 'flowboard-pbi036-'));
  const data = join(directory, 'data');
  const runId = randomUUID().replaceAll('-', '');
  let maintenance: Pool | undefined;
  let startAttempted = false;
  let stage = 'temporary scope';

  async function assertTemporaryScope() {
    const actual = await realpath(directory);
    const within = relative(temporaryRoot, actual);
    if (actual !== directory || dirname(actual) !== temporaryRoot || isAbsolute(within)
      || within.includes('..') || !basename(actual).startsWith('flowboard-pbi036-')) {
      throw new Error('Disposable temporary scope mismatch; directory retained');
    }
    if (existsSync(data) && await realpath(data) !== join(actual, 'data')) {
      throw new Error('Disposable data directory scope mismatch; directory retained');
    }
    return actual;
  }

  async function cleanup() {
    try {
      const actual = await assertTemporaryScope();
      if (startAttempted) {
        if (existsSync(join(data, 'postmaster.pid'))) {
          // Never stop a process whose executable, PID file or temporary scope is unknown.
          const port = Number((await readFile(join(data, 'postmaster.pid'), 'utf8')).split(/\r?\n/)[3]);
          await verifyClusterProcess(data, bin, port);
        }
        try {
          await exec(executable('pg_ctl'), ['-D', data, '-m', 'immediate', '-w', '-t', '15', 'stop'], {
            env: childEnv, windowsHide: true, timeout: 20000,
          });
        } catch {
          if (existsSync(join(data, 'postmaster.pid'))) throw new Error('Disposable cluster may still be running');
        }
      }
      if (existsSync(join(data, 'postmaster.pid'))) throw new Error('Disposable cluster still has a PID file');
      await assertTemporaryScope();
      await rm(actual, { recursive: true });
      console.log('PBI-036 disposable cluster stopped and verified temporary directory removed.');
    } catch {
      console.error('PBI-036 cleanup could not be verified; temporary directory retained.');
      process.exitCode = 1;
    }
  }

  try {
    await assertTemporaryScope();
    stage = 'PostgreSQL version';
    for (const name of ['postgres', 'initdb', 'pg_ctl', 'pg_dump', 'pg_restore', 'psql']) {
      const result = await exec(executable(name), ['--version'], { env: childEnv, windowsHide: true, timeout: 10000 });
      if (!/\(PostgreSQL\) 18\./.test(result.stdout)) throw new Error('PostgreSQL 18 required');
    }
    stage = 'initdb';
    await exec(executable('initdb'), [
      '-D', data, '--username=flowboard_disposable', '--auth=trust', '--no-locale', '--encoding=UTF8',
    ], { env: childEnv, windowsHide: true, timeout: 60000 });
    // PostgreSQL config quoting works on Windows and Unix; pg_ctl -o shell quoting differs.
    await appendFile(join(data, 'postgresql.conf'), "\nunix_socket_directories = ''\n");
    const port = await freePort();
    const clusterName = `flowboard_pbi036_${runId}`;
    stage = 'pg_ctl start';
    startAttempted = true;
    await exec(executable('pg_ctl'), [
      '-D', data, '-l', join(directory, 'server.log'), '-w', '-t', '15', 'start',
      '-o', `-h 127.0.0.1 -p ${port} -c max_connections=25 -c cluster_name=${clusterName}`,
    ], { env: childEnv, windowsHide: true, timeout: 20000 });

    stage = 'cluster identity';
    const processIdentity = await verifyClusterProcess(data, bin, port);
    maintenance = new pg.Pool({
      host: '127.0.0.1', port, database: 'postgres', user: 'flowboard_disposable',
      password: '', ssl: false, connectionTimeoutMillis: 3000,
    });
    const identity = (await maintenance.query(`SELECT current_setting('data_directory') AS directory,
      current_setting('cluster_name') AS cluster, host(inet_server_addr()) AS host,
      current_setting('server_version_num') AS version, current_setting('listen_addresses') AS listeners,
      extract(epoch FROM pg_postmaster_start_time())::bigint AS started,
      inet_server_port() AS port, current_user AS actor`)).rows[0];
    const canonical = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;
    const checks = {
      directory: canonical(await realpath(identity.directory)) === canonical(await realpath(data)),
      cluster: identity.cluster === clusterName, host: identity.host === '127.0.0.1',
      port: identity.port === port, actor: identity.actor === 'flowboard_disposable',
      version: Math.floor(Number(identity.version) / 10000) === 18,
      listeners: identity.listeners === '127.0.0.1',
      process: Math.abs(Number(identity.started) - processIdentity.started) <= 1,
    };
    if (Object.values(checks).some(valid => !valid)) {
      console.error(`PBI-036 cluster identity checks failed: ${Object.keys(checks).filter(key => !checks[key as keyof typeof checks]).join(', ')}.`);
      throw new Error('Disposable cluster identity mismatch');
    }
    await assertTemporaryScope();
    const database = `flowboard_test_pbi036_${runId}`;
    await maintenance.query(`CREATE DATABASE ${database}`);
    const guardedEnv = {
      ...childEnv, NODE_ENV: 'test', PBI036_ALLOW_DISPOSABLE: 'true', PBI036_DISPOSABLE_ID: runId, PBI036_PG_BIN: bin, PBI036_DATA_DIRECTORY: data,
      PBI036_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:${port}/${database}`,
    };
    const version = (await maintenance.query('SHOW server_version')).rows[0].server_version;
    console.log(`PBI-036 disposable PostgreSQL ${version}; loopback, port and cluster identity verified.`);
    if (storageDrill) {
      const target = `flowboard_restore_${runId}`;
      await maintenance.query(`CREATE DATABASE ${target}`);
      await maintenance.query(`COMMENT ON DATABASE ${target} IS 'pbi036:${runId}'`);
      stage = 'storage drill';
      const result = await exec(process.execPath, [join(process.cwd(), 'dist/src/restore/cli.js')], {
        env: { ...childEnv, RESTORE_DB_URL: `postgresql://flowboard_disposable@127.0.0.1:${port}/${target}`,
          RESTORE_DISPOSABLE_ID: runId, RESTORE_DATA_DIRECTORY: data, BACKUP_PG_BIN: bin },
        windowsHide: true, timeout: 900000, maxBuffer: 2 * 1024 * 1024,
      });
      // The CLI exit status proves completion; arbitrary child output is never forwarded.
      void result;
      return;
    }
    const require = createRequire(import.meta.url);
    const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
    stage = 'vitest';
    const suite = safetyOnly ? 'tests/restore.safety.postgres.test.ts' : 'tests/restore.postgres.test.ts';
    const result = await exec(process.execPath, [vitest, 'run', suite], {
      env: guardedEnv, windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024,
    });
    void result;

  } catch (error) {
    const child = error as { stdout?: string; stderr?: string; code?: string | number };
    // Never forward raw errors, server logs or child stdout/stderr.
    const code = child.code !== undefined && /^[A-Z0-9_-]+$/i.test(String(child.code)) ? String(child.code) : 'withheld';
    console.error(`PBI-036 disposable verification failed at ${stage} (code ${code}); target was local disposable.`);
    process.exitCode = 1;
  } finally {
    // Even a failed start may have created a running process; retain its directory unless stopped.
    try {
      await maintenance?.end();
    } finally {
      await cleanup();
    }
  }
}

await main();
