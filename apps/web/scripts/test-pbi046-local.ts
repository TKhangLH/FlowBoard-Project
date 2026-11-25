// Frontend HTTP integration launcher. Isolation checks mirror the existing BE launcher;
// it creates its own disposable cluster and never reads application environment files.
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
import { requirePbi046Database } from '../../api/tests/pbi046-disposable-guard.js';

const exec = promisify(execFile);
const webDirectory = process.cwd();
function visible(command: string, args: string[], options: {
  cwd?: string; env: NodeJS.ProcessEnv; windowsHide: boolean; timeout: number; maxBuffer: number;
}) {
  return new Promise<void>((resolve, reject) => {
    const child = execFile(command, args, options, error => error ? reject(error) : resolve());
    child.stdout?.pipe(process.stdout);
    child.stderr?.pipe(process.stderr);
  });
}
const bin = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? (process.platform === 'win32'
  ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = (name: string) => join(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
// Never inherit database configuration, credentials or dotenv options.
const childEnv: NodeJS.ProcessEnv = {};
for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
  if (process.env[key]) childEnv[key] = process.env[key];
}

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

async function main() {
  if (!process.argv.includes('--isolated-child')) {
    try {
      createRequire(join(webDirectory, '../api/package.json')).resolve('@fastify/multipart');
    } catch {
      console.error('PBI-046 frontend HTTP verification blocked: installed BE dependency @fastify/multipart is unavailable. No dependency was installed.');
      process.exitCode = 1;
      return;
    }
    try {
      // Emitted BE modules must retain the API package's dependency context.
      // This is ignored test build output; API source and manifests are untouched.
      const localRequire = createRequire(join(webDirectory, 'package.json'));
      const compiler = join(dirname(localRequire.resolve('typescript/package.json')), 'bin/tsc');
      const vite = join(dirname(localRequire.resolve('vite/package.json')), 'bin/vite.js');
      await visible(process.execPath, [vite, 'build', '--config', join(webDirectory, 'vite.pbi046-browser.config.ts')], {
        cwd: webDirectory, env: childEnv, windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024,
      });
      await visible(process.execPath, [compiler, '-p', join(webDirectory, 'tsconfig.pbi046-scripts.json'),
        '--outDir', join(webDirectory, '../api/.cache/pbi046-fe-server')], {
        cwd: webDirectory, env: childEnv, windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024,
      });
      await visible(process.execPath, [process.argv[1], bin, '--isolated-child'], {
        env: childEnv, windowsHide: true, timeout: 240000, maxBuffer: 2 * 1024 * 1024,
      });
    } catch {
      process.exitCode = 1;
    }
    return;
  }

  const { default: pg } = await import('pg');
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(join(temporaryRoot, 'flowboard-pbi046-'));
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
      || within.includes('..') || !basename(actual).startsWith('flowboard-pbi046-')) {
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
      await rm(actual, { recursive: true });
      console.log('PBI-046 disposable cluster stopped and verified temporary directory removed.');
    } catch {
      console.error('PBI-046 cleanup could not be verified; temporary directory retained.');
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
    const clusterName = `flowboard_pbi046_${runId}`;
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
      console.error(`PBI-046 cluster identity checks failed: ${Object.keys(checks).filter(key => !checks[key as keyof typeof checks]).join(', ')}.`);
      throw new Error('Disposable cluster identity mismatch');
    }
    await assertTemporaryScope();
    const database = `flowboard_test_pbi046_${runId}`;
    await maintenance.query(`CREATE DATABASE ${database}`);
    const guardedEnv = {
      ...childEnv, NODE_ENV: 'test', PBI046_ALLOW_DISPOSABLE: 'true', PBI046_DISPOSABLE_ID: runId,
      PBI046_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:${port}/${database}`,
    };
    const guarded = requirePbi046Database(guardedEnv);
    stage = 'disposable marker';
    testPool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false, connectionTimeoutMillis: 3000 });
    await testPool.query('CREATE TABLE pbi046_disposable_marker (run_id text PRIMARY KEY)');
    await testPool.query('INSERT INTO pbi046_disposable_marker VALUES ($1)', [runId]);
    await testPool.end();
    testPool = undefined;

    const version = (await maintenance.query('SHOW server_version')).rows[0].server_version;
    console.log(`PBI-046 disposable PostgreSQL ${version}; loopback, port and cluster identity verified.`);
    const require = createRequire(import.meta.url);
    const vitest = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
    stage = 'vitest';
    const suite = 'integration/pbi046.local.test.tsx';
    const apiPort = await freePort();
    await visible(process.execPath, [vitest, 'run', suite, '--config', 'vitest.pbi046.config.ts', '--maxWorkers=1', '--minWorkers=1'], {
      cwd: webDirectory,
      env: { ...guardedEnv, PBI046_FE_API_PORT: String(apiPort), PBI046_FE_TEMP: directory,
        VITE_API_URL: `http://127.0.0.1:${apiPort}` }, windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024,
    });

  } catch (error) {
    const child = error as { stdout?: string; stderr?: string; code?: string | number };
    if (stage === 'vitest' || stage === 'pg_ctl start') {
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
    console.error(`PBI-046 disposable verification failed at ${stage} (code ${code}); no external configuration was used.`);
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

await main();
