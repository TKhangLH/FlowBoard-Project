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
import { requireDisposableDatabase } from '../../tests/disposable-db-guard.js';

const exec = promisify(execFile);
async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (!address || typeof address === 'string') throw new Error('Loopback port allocation failed');
  return address.port;
}

export async function runDisposablePostgres(prefix: string, suite: string, regressionSuite?: string, suiteTimeoutMs = 120000) {
  if (!/^pbi[0-9]{3}$/.test(prefix)) throw new Error('Invalid disposable PostgreSQL test prefix');
  const label = `PBI-${prefix.slice(3)}`;
  const directoryPrefix = `flowboard-${prefix}-`;
  const marker = `${prefix}_disposable_marker`;
  const envPrefix = prefix.toUpperCase();
  const envKeys = {
    allowDisposable: `${envPrefix}_ALLOW_DISPOSABLE`,
    disposableId: `${envPrefix}_DISPOSABLE_ID`,
    testDatabaseUrl: `${envPrefix}_TEST_DATABASE_URL`,
  };
  const bin = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? (process.platform === 'win32'
    ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
  const executable = (name: string) => join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
  // Never inherit database configuration, credentials or dotenv options.
  const childEnv: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
    if (process.env[key]) childEnv[key] = process.env[key];
  }

  if (!process.argv.includes('--isolated-child')) {
    try {
      const switches = process.argv.slice(2).filter(arg => arg.startsWith('--') && arg !== '--isolated-child');
      const child = exec(process.execPath, [process.argv[1], bin, ...switches, '--isolated-child'], {
        env: childEnv, windowsHide: true, timeout: suiteTimeoutMs + 120000, maxBuffer: 2 * 1024 * 1024,
      });
      child.child.stdout?.pipe(process.stdout);
      child.child.stderr?.pipe(process.stderr);
      await child;
    } catch (error) {
      // Child output has already been streamed, including failure diagnostics.
      void error;
      process.exitCode = 1;
    }
    return;
  }

  const { default: pg } = await import('pg');
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, directoryPrefix));
  const data = join(directory, 'data');
  const runId = randomUUID().replaceAll('-', '');
  let maintenance: Pool | undefined;
  let testPool: Pool | undefined;
  let startAttempted = false;
  let stage = 'temporary scope';

  async function assertTemporaryScope() {
    const actual = await realpath(directory);
    const within = relative(temporaryRoot, actual);
    if (actual !== directory || dirname(actual) !== temporaryRoot || isAbsolute(within)
      || within.includes('..') || !basename(actual).startsWith(directoryPrefix)) {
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
      await rm(actual, { recursive: true, maxRetries: 5, retryDelay: 200 });
      console.log(`${label} disposable cluster stopped and verified temporary directory removed.`);
    } catch {
      console.error(`${label} cleanup could not be verified; temporary directory retained.`);
      process.exitCode = 1;
    }
  }

  try {
    await assertTemporaryScope();
    stage = 'initdb';
    await exec(executable('initdb'), [
      '-D', data, '--username=flowboard_disposable', '--auth=trust', '--no-locale', '--encoding=UTF8',
    ], { env: childEnv, windowsHide: true, timeout: 60000 });
    // PostgreSQL config quoting works on Windows and Unix; pg_ctl -o shell quoting differs.
    await appendFile(join(data, 'postgresql.conf'), "\nunix_socket_directories = ''\n");
    const port = await freePort();
    const clusterName = `flowboard_${prefix}_${runId}`;
    stage = 'pg_ctl start';
    startAttempted = true;
    await exec(executable('pg_ctl'), [
      '-D', data, '-l', join(directory, 'server.log'), '-w', '-t', '15', 'start',
      '-o', `-h 127.0.0.1 -p ${port} -c max_connections=25 -c cluster_name=${clusterName}`,
    ], { env: childEnv, windowsHide: true, timeout: 20000 });

    stage = 'cluster identity';
    maintenance = new pg.Pool({
      host: '127.0.0.1', port, database: 'postgres', user: 'flowboard_disposable',
      password: '', ssl: false, connectionTimeoutMillis: 3000,
    });
    const identity = (await maintenance.query(`SELECT current_setting('data_directory') AS directory,
      current_setting('cluster_name') AS cluster, host(inet_server_addr()) AS host,
      inet_server_port() AS port, current_user AS actor`)).rows[0];
    const canonical = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;
    const checks = {
      directory: canonical(await realpath(identity.directory)) === canonical(await realpath(data)),
      cluster: identity.cluster === clusterName, host: identity.host === '127.0.0.1',
      port: identity.port === port, actor: identity.actor === 'flowboard_disposable',
    };
    if (Object.values(checks).some(valid => !valid)) {
      console.error(`${label} cluster identity checks failed: ${Object.keys(checks).filter(key => !checks[key as keyof typeof checks]).join(', ')}.`);
      throw new Error('Disposable cluster identity mismatch');
    }
    await assertTemporaryScope();
    const database = `flowboard_test_${prefix}_${runId}`;
    await maintenance.query(`CREATE DATABASE ${database}`);
    const guardedEnv = {
      ...childEnv, NODE_ENV: 'test', [envKeys.allowDisposable]: 'true', [envKeys.disposableId]: runId,
      [envKeys.testDatabaseUrl]: `postgresql://flowboard_disposable@127.0.0.1:${port}/${database}`,
    };
    const guarded = requireDisposableDatabase(guardedEnv, { prefix, envKeys });
    stage = 'disposable marker';
    testPool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, connectionTimeoutMillis: 3000 });
    await testPool.query(`CREATE TABLE ${marker} (run_id text PRIMARY KEY)`);
    await testPool.query(`INSERT INTO ${marker} VALUES ($1)`, [runId]);
    await testPool.end();
    testPool = undefined;

    const version = (await maintenance.query('SHOW server_version')).rows[0].server_version;
    console.log(`${label} disposable PostgreSQL ${version}; loopback, port and cluster identity verified.`);
    const require = createRequire(import.meta.url);
    const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
    stage = 'vitest';
    const verification = exec(process.execPath, [vitest, 'run', suite], {
      env: guardedEnv, windowsHide: true, timeout: suiteTimeoutMs, maxBuffer: 2 * 1024 * 1024,
    });
    verification.child.stdout?.pipe(process.stdout);
    verification.child.stderr?.pipe(process.stderr);
    await verification;
    if (regressionSuite) {
      const regression = await exec(process.execPath, [vitest, 'run', regressionSuite], {
        env: { ...guardedEnv, AUTH_ALLOW_LOCAL_DATABASE: 'true', AUTH_TEST_DATABASE_URL: guarded.connectionString },
        windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024,
      });
      process.stdout.write(regression.stdout);
      process.stderr.write(regression.stderr);
    }
  } catch (error) {
    const child = error as { stdout?: string; stderr?: string; code?: string | number };
    if (stage === 'pg_ctl start') {
      process.stdout.write(child.stdout ?? '');
      process.stderr.write(child.stderr ?? '');
    }
    if (stage === 'pg_ctl start') {
      // Only this launcher's freshly generated log, with synthetic local configuration.
      await assertTemporaryScope();
      const log = join(directory, 'server.log');
      if (existsSync(log)) process.stderr.write(await readFile(log, 'utf8'));
    }
    const code = child.code !== undefined && /^[A-Z0-9_-]+$/i.test(String(child.code)) ? String(child.code) : 'withheld';
    console.error(`${label} disposable verification failed at ${stage} (code ${code}); no external configuration was used.`);
    process.exitCode = 1;
  } finally {
    // Even a failed start may have created a running process; retain its directory unless stopped.
    try {
      await testPool?.end();
      await maintenance?.end();
    } finally {
      await cleanup();
    }
  }
}
