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
import { isolatedEnvironment, storageConfiguration, childOutput, type LauncherFailure } from '../src/restore/config.js';
import { verifyClusterProcess } from '../src/restore/identity.js';
import { BackupError } from '../src/backup/core.js';
import { readDrillOutcome, readRestoreEvidence, saveDrillReport, type DrillOutcome } from '../src/restore/drill-report.js';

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
  if (process.argv.includes('--isolated-child')) {
    let result: DrillOutcome;
    try {
      result = await runIsolated();
    } catch {
      result = { failure: { stage: 'temporary scope', code: 'STEP_FAILED' }, cleanup: 'NOT_CREATED' };
    }
    const { failure, cleanup, restore } = result;
    if (storageDrill) console.log(JSON.stringify(result));
    else if (failure) console.log(JSON.stringify({ status: 'FAIL', ...failure, cleanup }));
    if (failure || (storageDrill && restore?.status !== 'PASS')) process.exitCode = 1;
    return;
  }

  if (storageDrill) {
    await runStorageDrill();
    return;
  }
  try {
    await exec(process.execPath, [process.argv[1], bin, '--isolated-child', ...(safetyOnly ? ['--safety-only'] : [])], {
      env: childEnv, windowsHide: true, timeout: 240000, maxBuffer: 2 * 1024 * 1024,
    });
    console.log(`PBI-036 ${safetyOnly ? 'safety integration' : 'fixture integration'} PASS; isolated cluster cleanup verified.`);
  } catch (error) {
    const child = error as { stdout?: string; killed?: boolean; signal?: string };
    console.log(JSON.stringify(childOutput(child.stdout ?? '') ?? { status: 'FAIL', stage: 'isolated runner',
      code: child.killed && child.signal === 'SIGTERM' ? 'STEP_TIMEOUT' : 'ISOLATED_RUN_FAILED', cleanup: 'UNVERIFIED' }));
    process.exitCode = 1;
  }
}

async function runStorageDrill() {
  let result: Omit<DrillOutcome, 'failure'> & { failure?: { stage: string; code: string } };
  try {
    if (safetyOnly) throw new BackupError('CONFLICTING_MODES');
    const { source } = storageConfiguration(childEnv);
    const child = await exec(process.execPath, [process.argv[1], bin, '--isolated-child', '--storage-drill'], {
      env: childEnv, windowsHide: true, timeout: 1200000, maxBuffer: 2 * 1024 * 1024,
    }).then(({ stdout }) => ({ stdout, failed: false }), (error: { stdout?: string; code?: number; killed?: boolean; signal?: string }) => {
      if (error.code === 1) return { stdout: error.stdout ?? '', failed: true };
      throw new BackupError(error.killed && error.signal === 'SIGTERM' ? 'STEP_TIMEOUT' : 'ISOLATED_RUN_FAILED');
    });
    const report = readDrillOutcome(child.stdout, source);
    if (!report || child.failed !== (!!report.failure || report.restore?.status !== 'PASS')) throw new BackupError('INVALID_DRILL_REPORT');
    result = report;
  } catch (error) {
    const code = error instanceof BackupError ? error.code : 'ISOLATED_RUN_FAILED';
    result = code === 'CONFIGURATION' || code === 'CONFLICTING_MODES'
      ? { cleanup: 'NOT_CREATED', failure: { stage: 'configuration', code } }
      : { cleanup: 'UNVERIFIED', failure: { stage: 'isolated runner', code } };
  }
  const status = result.failure ? 'FAIL' : result.restore?.status ?? 'FAIL';
  try {
    const report = await saveDrillReport(process.cwd(), { status, ...result });
    console.log(JSON.stringify({ status, code: result.failure?.code ?? result.restore?.code, cleanup: result.cleanup, report }));
  } catch {
    console.log(JSON.stringify({ status: 'FAIL', code: 'REPORT_WRITE_FAILED', cleanup: result.cleanup }));
    process.exitCode = 1;
    return;
  }
  if (status !== 'PASS') process.exitCode = 1;
}

async function runIsolated(): Promise<DrillOutcome> {
  const { default: pg } = await import('pg');
  const temporaryRoot = await realpath(tmpdir());
  const runId = randomUUID().replaceAll('-', '');
  const directory = await mkdtemp(join(temporaryRoot, 'flowboard-pbi036-'));
  const data = join(directory, 'data');
  let maintenance: Pool | undefined;
  let startAttempted = false;
  let stage: LauncherFailure['stage'] = 'temporary scope';
  let failure: Omit<LauncherFailure, 'status' | 'cleanup'> | undefined;
  let restore: DrillOutcome['restore'];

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
      // PostgreSQL's log handle can take a moment to be released on Windows.
      await rm(actual, { recursive: true, maxRetries: 6, retryDelay: 200 });
      return true;
    } catch {
      return false;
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
    stage = 'allocate loopback port';
    const port = await freePort();
    const clusterName = `flowboard_pbi036_${runId}`;
    stage = 'pg_ctl start';
    startAttempted = true;
    await exec(executable('pg_ctl'), [
      '-D', data, '-l', join(directory, 'server.log'), '-w', '-t', '15', 'start',
      '-o', `-h 127.0.0.1 -p ${port} -c max_connections=25 -c cluster_name=${clusterName}`,
    ], { env: childEnv, windowsHide: true, timeout: 20000 });

    stage = 'cluster process identity';
    const processIdentity = await verifyClusterProcess(data, bin, port);
    stage = 'cluster SQL identity';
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
    if (Object.values(checks).some(valid => !valid)) throw new BackupError('UNSAFE_DESTINATION');
    await assertTemporaryScope();
    stage = 'create disposable database';
    const database = `flowboard_test_pbi036_${runId}`;
    await maintenance.query(`CREATE DATABASE ${database}`);
    const guardedEnv = {
      ...childEnv, NODE_ENV: 'test', PBI036_ALLOW_DISPOSABLE: 'true', PBI036_DISPOSABLE_ID: runId, PBI036_PG_BIN: bin, PBI036_DATA_DIRECTORY: data,
      PBI036_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:${port}/${database}`,
    };
    if (storageDrill) {
      const target = `flowboard_restore_${runId}`;
      await maintenance.query(`CREATE DATABASE ${target}`);
      await maintenance.query(`COMMENT ON DATABASE ${target} IS 'pbi036:${runId}'`);
      stage = 'storage drill';
      const cli = await exec(process.execPath, [join(process.cwd(), 'dist/src/restore/cli.js')], {
        env: { ...childEnv, RESTORE_DB_URL: `postgresql://flowboard_disposable@127.0.0.1:${port}/${target}`,
          RESTORE_DISPOSABLE_ID: runId, RESTORE_DATA_DIRECTORY: data, BACKUP_PG_BIN: bin },
        windowsHide: true, timeout: 900000, maxBuffer: 2 * 1024 * 1024,
      }).then(({ stdout }) => ({ stdout, failed: false }), (error: { stdout?: string; code?: number }) => {
        if (error.code === 1) return { stdout: error.stdout ?? '', failed: true };
        throw error;
      });
      const { source } = storageConfiguration(childEnv);
      restore = readRestoreEvidence(cli.stdout, source);
      if (!restore || cli.failed !== (restore.status !== 'PASS')) {
        restore = undefined;
        throw new BackupError('INVALID_RESTORE_REPORT');
      }
    } else {
      stage = safetyOnly ? 'safety integration' : 'fixture integration';
      const require = createRequire(import.meta.url);
      const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
      const suite = safetyOnly ? 'tests/restore.safety.postgres.test.ts' : 'tests/restore.postgres.test.ts';
      await exec(process.execPath, [vitest, 'run', suite], {
        env: guardedEnv, windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024,
      });
    }

  } catch (error) {
    const child = error as { killed?: boolean; signal?: string };
    let code: LauncherFailure['code'] = child.killed && child.signal === 'SIGTERM' ? 'STEP_TIMEOUT' : 'STEP_FAILED';
    if (error instanceof BackupError && (error.code === 'UNSAFE_DESTINATION' || error.code === 'DESTINATION_UNAVAILABLE'
      || error.code === 'PROCESS_INSPECTION_TIMEOUT' || error.code === 'PROCESS_INSPECTION_FAILED'
      || error.code === 'INVALID_RESTORE_REPORT')) {
      code = error.code;
    }
    failure = { stage, code };
  }
  try {
    await maintenance?.end();
  } catch {
    failure ??= { stage: 'close database pool', code: 'STEP_FAILED' };
  }
  // Even a failed start may have created a running process.
  const cleaned = await cleanup();
  if (!cleaned) failure ??= { stage: 'cleanup', code: 'CLEANUP_FAILED' };
  return { failure, restore, cleanup: cleaned ? 'VERIFIED' : 'UNVERIFIED' };
}

await main();
