import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { BackupError } from './core.js';
import type { PgBackup, SnapshotEvidence } from './runner.js';
const exec = promisify(execFile);
const snapshotQuery = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SELECT json_build_object(
  'snapshot', pg_export_snapshot(),
  'users', (SELECT count(*) FROM public.users)::text,
  'workspaces', (SELECT count(*) FROM public.workspaces)::text,
  'boards', (SELECT count(*) FROM public.boards)::text,
  'cards', (SELECT count(*) FROM public.cards)::text,
  'vault', COALESCE((
    SELECT CASE WHEN has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
      AND NOT row_security_active(c.oid) AND c.relkind IN ('r', 'p') THEN 'READABLE' ELSE 'UNKNOWN' END
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'vault' AND c.relname = 'secrets'
  ), 'ABSENT')
);
`;

function count(value: unknown) {
  if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new BackupError('SNAPSHOT_EVIDENCE_INVALID');
  }
  return Number(value);
}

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
  private executable(name: string) {
    return this.bin ? join(this.bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`) : name;
  }
  private async command(name: string, args: string[], timeout = 600000) {
    try {
      return (await exec(this.executable(name),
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
  async dump(path: string, captureSnapshot = false): Promise<SnapshotEvidence | undefined> {
    const args = ['-w', '-Fc', '--file', path];
    if (!captureSnapshot) {
      await this.command('pg_dump', args);
      return;
    }

    const psql = spawn(this.executable('psql'), ['-X', '-w', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {
      env: { ...this.env, PGAPPNAME: 'flowboard_pbi004_snapshot' }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    psql.on('error', () => {}); // The close event and absent evidence handle process failures.
    psql.stdin.on('error', () => {}); // psql may have already exited on a SQL error.
    const closed = new Promise<number | null>(resolve => psql.once('close', resolve));
    const deadline = setTimeout(() => psql.kill('SIGKILL'), 690000);
    const lines = createInterface({ input: psql.stdout, crlfDelay: Infinity });
    const output = lines[Symbol.asyncIterator]();
    let evidence: SnapshotEvidence;
    let exitCode: number | null;
    try {
      psql.stdin.write(snapshotQuery);
      const row = await output.next();
      if (row.done) throw new BackupError('SNAPSHOT_FAILED');
      const data = JSON.parse(row.value) as Record<string, unknown>;
      const snapshot = data.snapshot;
      if (typeof snapshot !== 'string' || !/^[\dA-Fa-f]+-[\dA-Fa-f]+-\d+$/.test(snapshot)
        || (data.vault !== 'ABSENT' && data.vault !== 'UNKNOWN' && data.vault !== 'READABLE')) {
        throw new BackupError('SNAPSHOT_EVIDENCE_INVALID');
      }
      evidence = { users: count(data.users), workspaces: count(data.workspaces), boards: count(data.boards),
        cards: count(data.cards), vaultHasRows: data.vault === 'ABSENT' ? false : 'UNKNOWN' };
      if (data.vault === 'READABLE') {
        psql.stdin.write('SELECT EXISTS (SELECT 1 FROM vault.secrets);\n');
        const vault = await output.next();
        if (vault.done || !['t', 'f'].includes(vault.value)) throw new BackupError('SNAPSHOT_FAILED');
        evidence.vaultHasRows = vault.value === 't';
      }
      await this.command('pg_dump', [...args, `--snapshot=${snapshot}`]);
    } catch (error) {
      throw error instanceof BackupError ? error : new BackupError('SNAPSHOT_FAILED');
    } finally {
      psql.stdin.end('ROLLBACK;\n');
      exitCode = await closed;
      clearTimeout(deadline);
      lines.close();
    }
    if (exitCode !== 0) throw new BackupError('SNAPSHOT_FAILED');
    return evidence;
  }
  async validate(path: string) { await this.command('pg_restore', ['--list', path], 60000); }
}
