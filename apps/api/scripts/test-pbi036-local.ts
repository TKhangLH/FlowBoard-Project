import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { access, appendFile, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { basename, dirname, join, relative, isAbsolute } from 'node:path';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import type { Pool } from 'pg';
import { approvedArchive, isolatedEnvironment, storageConfiguration, childOutput, type LauncherFailure } from '../src/restore/config.js';
import { verifyClusterProcess } from '../src/restore/identity.js';
import { BackupError } from '../src/backup/core.js';
import { readDrillOutcome, readRestoreEvidence, saveDrillReport, type DrillOutcome } from '../src/restore/drill-report.js';
import { approvedNoLoginRoles, createNoLoginRoleSql } from '../src/restore/disposable-roles.js';
import { PostgresRestore } from '../src/restore/pg.js';
import { checkSchemaRoles } from '../src/restore/schema-role-check.js';

const exec = promisify(execFile);
const storageDrill = process.argv.includes('--storage-drill');
const safetyOnly = process.argv.includes('--safety-only');
const schemaOption = process.argv.find(arg => arg === '--schema-role-check' || arg.startsWith('--schema-role-check='));
const vaultOption = process.argv.find(arg => arg === '--vault-key-script' || arg.startsWith('--vault-key-script='));
const vaultArgs = vaultOption ? [vaultOption] : [];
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
  if (schemaOption) {
    const archive = schemaOption.slice('--schema-role-check='.length);
    const sha256 = process.argv.find(arg => arg.startsWith('--archive-sha256='))?.slice('--archive-sha256='.length);
    if (storageDrill || safetyOnly || process.platform !== 'linux' || !isAbsolute(archive) || !sha256
      || !/^[a-f0-9]{64}$/.test(sha256)
      || Object.values(networkInterfaces()).flat().some(address => address && !address.internal)
      || !(await stat(archive).catch(() => undefined))?.isFile()) {
      console.log(JSON.stringify({ status: 'FAIL', code: 'SCHEMA_CHECK_CONFIGURATION', cleanup: 'NOT_CREATED' }));
      process.exitCode = 1;
      return;
    }
    const result = await runIsolated({ archive, sha256 }).catch(() => ({ cleanup: 'UNVERIFIED' as const, schema: undefined, failure: undefined }));
    const status = result.schema?.status === 'PASS' && !result.failure && result.cleanup === 'VERIFIED' ? 'PASS' : 'FAIL';
    console.log(JSON.stringify({ status, code: result.failure?.code ?? result.schema?.code,
      missingRoles: result.schema?.missingRoles, cleanup: result.cleanup }));
    if (status !== 'PASS') process.exitCode = 1;
    return;
  }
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
    await exec(process.execPath, [process.argv[1], bin, '--isolated-child', ...vaultArgs, ...(safetyOnly ? ['--safety-only'] : [])], {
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
    const approved = approvedArchive(childEnv, source);
    approvedNoLoginRoles(childEnv);
    const child = await exec(process.execPath, [process.argv[1], bin, '--isolated-child', '--storage-drill', ...vaultArgs], {
      env: childEnv, windowsHide: true, timeout: 1200000, maxBuffer: 2 * 1024 * 1024,
    }).then(({ stdout }) => ({ stdout, failed: false }), (error: { stdout?: string; code?: number; killed?: boolean; signal?: string }) => {
      if (error.code === 1) return { stdout: error.stdout ?? '', failed: true };
      throw new BackupError(error.killed && error.signal === 'SIGTERM' ? 'STEP_TIMEOUT' : 'ISOLATED_RUN_FAILED');
    });
    const report = readDrillOutcome(child.stdout, source);
    if (!report || (report.restore?.backupKey !== undefined && report.restore.backupKey !== approved.backupKey)
      || child.failed !== (!!report.failure || report.restore?.status !== 'PASS')) throw new BackupError('INVALID_DRILL_REPORT');
    result = report;
  } catch (error) {
    const code = error instanceof BackupError ? error.code : 'ISOLATED_RUN_FAILED';
    result = ['CONFIGURATION', 'CONFLICTING_MODES', 'APPROVED_ARCHIVE_REQUIRED', 'APPROVED_NOLOGIN_ROLE_INVALID'].includes(code)
      ? { cleanup: 'NOT_CREATED', failure: { stage: 'configuration', code } }
      : { cleanup: 'UNVERIFIED', failure: { stage: 'isolated runner', code } };
  }
  const status = result.failure ? 'FAIL' : result.restore?.status ?? 'FAIL';
  try {
    const report = await saveDrillReport(process.cwd(), { status, ...result });
    console.log(JSON.stringify({ status, code: result.failure?.code ?? result.restore?.code,
      postgresError: result.restore?.postgresError, missingRole: result.restore?.missingRole, cleanup: result.cleanup, report }));
  } catch {
    console.log(JSON.stringify({ status: 'FAIL', code: 'REPORT_WRITE_FAILED', cleanup: result.cleanup }));
    process.exitCode = 1;
    return;
  }
  if (status !== 'PASS') process.exitCode = 1;
}

async function runIsolated(schemaInput?: { archive: string; sha256: string }):
  Promise<DrillOutcome & { schema?: Awaited<ReturnType<typeof checkSchemaRoles>> }> {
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
  let schema: Awaited<ReturnType<typeof checkSchemaRoles>> | undefined;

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
    stage = 'vault configuration';
    let vaultKeyScript: string | undefined;
    if (vaultOption) {
      const path = vaultOption.slice('--vault-key-script='.length);
      // Vault invokes this path through a shell. Accept a canonical path without shell syntax.
      try {
        if (process.platform !== 'linux' || !/^\/[A-Za-z0-9_./-]+$/.test(path) || await realpath(path) !== path
          || !(await stat(path)).isFile()) throw new Error();
        await access(path, constants.X_OK);
        vaultKeyScript = path;
      } catch { throw new BackupError('VAULT_NOT_CONFIGURED'); }
    }
    stage = 'PostgreSQL version';
    for (const name of ['postgres', 'initdb', 'pg_ctl', 'pg_dump', 'pg_restore', 'psql']) {
      const result = await exec(executable(name), ['--version'], { env: childEnv, windowsHide: true, timeout: 10000 });
      if (!/\(PostgreSQL\) 18\./.test(result.stdout)) throw new Error('PostgreSQL 18 required');
    }
    const modules = (await exec(executable('pg_config'), ['--pkglibdir'], {
      env: childEnv, windowsHide: true, timeout: 10000,
    })).stdout.trim();
    const libraries: string[] = [];
    if (existsSync(join(modules, `pg_stat_statements.${process.platform === 'win32' ? 'dll' : 'so'}`))) {
      libraries.push('pg_stat_statements');
    }
    if (vaultKeyScript) {
      stage = 'vault configuration';
      if (!existsSync(join(modules, 'supabase_vault.so')) || !libraries.includes('pg_stat_statements')) {
        throw new BackupError('EXTENSION_UNAVAILABLE');
      }
      libraries.push('supabase_vault');
    }
    stage = 'initdb';
    await exec(executable('initdb'), [
      '-D', data, '--username=flowboard_disposable', '--auth=trust', '--no-locale', '--encoding=UTF8',
    ], { env: childEnv, windowsHide: true, timeout: 60000 });
    // PostgreSQL config quoting works on Windows and Unix; pg_ctl -o shell quoting differs.
    await appendFile(join(data, 'postgresql.conf'), "\nunix_socket_directories = ''\n"
      + `shared_preload_libraries = '${libraries.join(',')}'\n`
      + (vaultKeyScript ? `vault.getkey_script = '${vaultKeyScript}'\n` : ''));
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
      ...(vaultKeyScript ? { PBI036_TEST_VAULT: 'true' } : {}),
    };
    if (schemaInput || storageDrill) {
      if (storageDrill) {
        for (const role of approvedNoLoginRoles(childEnv)) await maintenance.query(createNoLoginRoleSql(role));
      }
      const target = `flowboard_restore_${runId}`;
      await maintenance.query(`CREATE DATABASE ${target}`);
      await maintenance.query(`COMMENT ON DATABASE ${target} IS 'pbi036:${runId}'`);
      stage = 'storage drill';
      const targetUrl = `postgresql://flowboard_disposable@127.0.0.1:${port}/${target}`;
      if (schemaInput) {
        const restoreDb = new PostgresRestore(targetUrl, runId, data, bin);
        try {
          schema = await checkSchemaRoles(schemaInput.archive, schemaInput.sha256, directory, restoreDb, maintenance);
        } finally {
          await restoreDb.close();
        }
      } else {
        const cli = await exec(process.execPath, [join(process.cwd(), 'dist/src/restore/cli.js')], {
          env: { ...childEnv, RESTORE_DB_URL: targetUrl,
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
      || error.code === 'INVALID_RESTORE_REPORT' || error.code === 'VAULT_NOT_CONFIGURED'
      || error.code === 'EXTENSION_UNAVAILABLE')) {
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
  return { failure, restore, schema, cleanup: cleaned ? 'VERIFIED' : 'UNVERIFIED' };
}

await main();
