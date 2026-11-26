import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { BackupError } from './core.js';
import type { PgBackup } from './runner.js';
const exec = promisify(execFile);
export class PostgresBackup implements PgBackup {
  private env: NodeJS.ProcessEnv;
  constructor(db: string, private bin = '') {
    this.env = {};
    for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[key]) this.env[key] = process.env[key];
    // Supply libpq fields explicitly: PGDATABASE env does not expand a URI.
    // Credentials stay out of argv, logs and inherited application configuration.
    const url = new URL(db);
    for (const key of url.searchParams.keys()) if (!['sslmode', 'connect_timeout'].includes(key)) throw new BackupError('PG_UNSUPPORTED_PARAMETER');
    const sslmode = url.searchParams.get('sslmode') ?? 'prefer';
    if (!['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(sslmode)) throw new BackupError('PG_SSLMODE');
    Object.assign(this.env, { PGHOST: url.hostname.replace(/^\[|\]$/g, ''), PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGSSLMODE: sslmode,
      PGCONNECT_TIMEOUT: '15', PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=600000' });
  }
  private async command(name: string, args: string[], timeout = 600000) {
    try {
      return (await exec(this.bin ? join(this.bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`) : name,
        args, { env: this.env, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })).stdout;
    } catch { throw new BackupError('PG_COMMAND_FAILED'); }
  }
  async precheck() {
    const client = /\b(\d+)\./.exec(await this.command('pg_dump', ['--version'], 30000));
    const server = (await this.command('psql', ['-X', '-w', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', 'SHOW server_version_num'], 30000)).trim();
    if (!client || !/^\d+$/.test(server) || Number(client[1]) < Math.floor(Number(server) / 10000)) throw new BackupError('PG_VERSION_MISMATCH');
    const readonly = (await this.command('psql', ['-X', '-w', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', 'SHOW default_transaction_read_only'], 30000)).trim();
    if (readonly !== 'on') throw new BackupError('PG_READ_ONLY_REQUIRED');
  }
  async dump(path: string) { await this.command('pg_dump', ['-w', '-Fc', '--file', path]); }
  async validate(path: string) { await this.command('pg_restore', ['--list', path], 60000); }
}
