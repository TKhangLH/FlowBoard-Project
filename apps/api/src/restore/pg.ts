import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join, dirname, basename } from 'node:path';
import { realpath, readFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { BackupError } from '../backup/core.js';
import { archiveCounts, destination, tables, type Counts } from './core.js';
import { verifyClusterProcess } from './identity.js';
import { archiveExtensions } from './extensions.js';
import { PostgresCommandError } from './postgres-error.js';
const exec = promisify(execFile);
export class PostgresRestore {
  readonly pool: pg.Pool;
  private env: NodeJS.ProcessEnv = {};
  private url: URL;
  constructor(uri: string, private id: string, private dataDirectory: string, private bin = '', private timeout = 600000) {
    this.url = destination(uri, id);
    for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[key]) this.env[key] = process.env[key];
    Object.assign(this.env, { PGHOST: '127.0.0.1', PGPORT: this.url.port, PGUSER: 'flowboard_disposable',
      PGPASSWORD: decodeURIComponent(this.url.password), PGDATABASE: this.url.pathname.slice(1), PGSSLMODE: 'disable',
      LC_ALL: 'C', PGCONNECT_TIMEOUT: '3', PGOPTIONS: '-c statement_timeout=600000' });
    this.pool = new pg.Pool({ connectionString: uri, ssl: false, connectionTimeoutMillis: 3000, statement_timeout: 10000, max: 2 });
  }
  private async command(name: string, args: string[], timeout = this.timeout) {
    try {
      return (await exec(this.bin ? join(this.bin, name + (process.platform === 'win32' ? '.exe' : '')) : name,
        args, { env: this.env, windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024 })).stdout;
    } catch (error) { throw new PostgresCommandError(error); }
  }
  async validateArchive(path: string) {
    const list = await this.command('pg_restore', ['--list', path], 60000);
    const source = /Dumped from database version: (\d+)\./.exec(list);
    const dumper = /Dumped by pg_dump version: (\d+)\./.exec(list);
    const client = /\b(\d+)\./.exec(await this.command('pg_restore', ['--version'], 30000));
    const server = Number((await this.pool.query('SHOW server_version_num')).rows[0].server_version_num);
    if (!source || !dumper || !client || Number(client[1]) < Number(dumper[1]) || Number(client[1]) < Math.floor(server / 10000)
      || Math.floor(server / 10000) < Number(source[1])) throw new BackupError('PG_VERSION_MISMATCH');
    const extensions = archiveExtensions(list);
    if (extensions.length) {
      const available = await this.pool.query<{ name: string }>(
        'SELECT name FROM pg_catalog.pg_available_extensions WHERE name = ANY($1::text[])', [extensions]);
      const names = new Set(available.rows.map(row => row.name));
      if (extensions.some(name => !names.has(name))) throw new BackupError('EXTENSION_UNAVAILABLE');
      const preload = (await this.pool.query<{ shared_preload_libraries: string }>('SHOW shared_preload_libraries'))
        .rows[0].shared_preload_libraries.split(',').map(name => name.trim());
      if (extensions.includes('pg_stat_statements') && !preload.includes('pg_stat_statements')) {
        throw new BackupError('EXTENSION_NOT_PRELOADED');
      }
      if (extensions.includes('supabase_vault') && (!preload.includes('supabase_vault')
        || !(await this.pool.query("SELECT current_setting('vault.getkey_script', true) AS script")).rows[0].script)) {
        throw new BackupError('VAULT_NOT_CONFIGURED');
      }
    }
  }
  async inspect(path: string) {
    await this.validateArchive(path);
    const output = join(dirname(path), 'snapshot.sql');
    await this.command('pg_restore', ['--data-only', '--schema=public', ...tables.map(table => `--table=${table}`),
      '--file', output, path]);
    await chmod(output, 0o600);
    return archiveCounts(await readFile(output, 'utf8'));
  }
  async guard() {
    const root = await realpath(tmpdir()); const data = await realpath(this.dataDirectory);
    if (basename(data) !== 'data' || dirname(dirname(data)) !== root || !basename(dirname(data)).startsWith('flowboard-pbi036-')) throw new BackupError('UNSAFE_DESTINATION');
    try {
      const processIdentity = await verifyClusterProcess(data, this.bin, Number(this.url.port));
      const row = (await this.pool.query(`SELECT current_database() AS db, current_user AS actor,
        current_setting('cluster_name') AS cluster, current_setting('data_directory') AS directory,
        current_setting('server_version_num') AS version, current_setting('listen_addresses') AS listeners,
        extract(epoch FROM pg_postmaster_start_time())::bigint AS started,
        host(inet_server_addr()) AS host, inet_server_port() AS port,
        shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname=current_database()`)).rows[0];
      const canonical = (p: string) => process.platform === 'win32' ? p.toLowerCase() : p;
      if (row.db !== this.url.pathname.slice(1) || row.actor !== 'flowboard_disposable' || row.cluster !== `flowboard_pbi036_${this.id}`
        || row.host !== '127.0.0.1' || row.port !== Number(this.url.port) || row.marker !== `pbi036:${this.id}`
        || Math.floor(Number(row.version) / 10000) !== 18 || row.listeners !== '127.0.0.1'
        || Math.abs(Number(row.started) - processIdentity.started) > 1
        || canonical(await realpath(row.directory)) !== canonical(data)) throw new BackupError('UNSAFE_DESTINATION');
      const objects = await this.pool.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname !~ '^pg_toast'
        UNION ALL SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','pg_catalog','information_schema') AND nspname !~ '^pg_toast' AND nspname !~ '^pg_temp'
        UNION ALL SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
        UNION ALL SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public'
        UNION ALL SELECT 1 FROM pg_extension WHERE extname <> 'plpgsql'`);
      if (objects.rowCount) throw new BackupError('DESTINATION_NOT_EMPTY');
    } catch (error) { if (error instanceof BackupError) throw error; throw new BackupError('DESTINATION_UNAVAILABLE'); }
  }
  async restore(path: string) {
    await this.guard();
    await this.command('pg_restore', ['-w', '--dbname', this.url.pathname.slice(1), '--single-transaction', '--exit-on-error', '--no-owner', '--no-acl', path]);
  }
  async restoreSchema(path: string) {
    await this.guard();
    await this.command('pg_restore', ['-w', '--dbname', this.url.pathname.slice(1), '--schema-only',
      '--single-transaction', '--exit-on-error', '--no-owner', '--no-acl', path], 60000);
  }
  async verify() {
    const counts: Partial<Counts> = {};
    for (const table of tables) {
      if (!(await this.pool.query('SELECT to_regclass($1) AS name', [`public.${table}`])).rows[0].name) continue;
      const value = Number((await this.pool.query(`SELECT count(*) AS count FROM public.${table}`)).rows[0].count);
      if (!Number.isSafeInteger(value)) throw new BackupError('COUNT_OVERFLOW');
      counts[table] = value;
    }
    return counts;
  }
  async relations() {
    for (const [child, column, parent] of [['workspaces','owner_id','users'], ['boards','workspace_id','workspaces'], ['lists','board_id','boards'], ['cards','list_id','lists']]) {
      const result = await this.pool.query(`SELECT 1 FROM public.${child} c LEFT JOIN public.${parent} p ON c.${column}=p.id WHERE p.id IS NULL LIMIT 1`);
      if (result.rowCount) throw new BackupError('ORPHAN_DATA');
    }
    const vault = await this.pool.query("SELECT 1 FROM pg_extension WHERE extname = 'supabase_vault'");
    if (vault.rowCount) {
      try {
        const result = await this.pool.query<{ verified: boolean }>(
          'SELECT count(*) = count(decrypted_secret) AS verified FROM vault.decrypted_secrets');
        if (result.rows[0].verified !== true) throw new Error();
      } catch { throw new BackupError('VAULT_VERIFICATION_FAILED'); }
    }
  }
  async close() { await this.pool.end(); }
}
