export class BackupError extends Error {
  constructor(public readonly code: string, public readonly transient = false) { super(code); }
}
export function safeFailure(stage: string, error: unknown) {
  return `FAILED ${stage} ${error instanceof BackupError && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'INTERNAL'}`;
}
const required = (env: NodeJS.ProcessEnv, key: string) => {
  const value = env[key];
  if (!value || value.trim() !== value) throw new BackupError('CONFIGURATION');
  return value;
};
function parseBackupUrl(value: string, key: 'BACKUP_DB_URL' | 'BACKUP_STORAGE_ENDPOINT') {
  try {
    return new URL(value);
  } catch {
    throw new BackupError(`INVALID_${key}`);
  }
}
export function config(env: NodeJS.ProcessEnv) {
  const environment = required(env, 'BACKUP_ENVIRONMENT');
  const countText = env.BACKUP_RETENTION_COUNT ?? '3';
  const count = Number(countText);
  const prefix = required(env, 'BACKUP_STORAGE_PREFIX');
  const bucket = required(env, 'BACKUP_STORAGE_BUCKET');
  const attachments = required(env, 'ATTACHMENT_BUCKET');
  const endpoint = parseBackupUrl(required(env, 'BACKUP_STORAGE_ENDPOINT'), 'BACKUP_STORAGE_ENDPOINT');
  const db = required(env, 'BACKUP_DB_URL');
  const dbUrl = parseBackupUrl(db, 'BACKUP_DB_URL');
  const token = required(env, 'BACKUP_STORAGE_TOKEN');
  const run = required(env, 'GITHUB_RUN_ID');
  const attempt = required(env, 'GITHUB_RUN_ATTEMPT');
  if (!['prod', 'staging'].includes(environment) || !/^[1-9]\d*$/.test(countText) || !Number.isSafeInteger(count)
    || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix)
    || !/^[a-zA-Z0-9_-]+$/.test(bucket) || bucket === attachments
    || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
    || !['postgres:', 'postgresql:'].includes(dbUrl.protocol) || !dbUrl.hostname || dbUrl.pathname.length < 2
    || !/^\d+$/.test(run) || !/^[1-9]\d*$/.test(attempt)
    || env.BACKUP_ENCRYPTION_KEY_REF) throw new BackupError('CONFIGURATION');
  return { environment, count, prefix: `${prefix}/${environment}/`, bucket, endpoint: endpoint.origin, db, token, run, attempt };
}
export type BackupConfig = ReturnType<typeof config>;
export function objectKey(prefix: string, environment: string, date: Date, run: string, attempt: string) {
  // Truncate only the filename timestamp; keep the caller's Date unchanged.
  // Run/attempt disambiguate concurrent runs; storage refuses differing bytes at an existing key.
  return `${prefix}flowboard_${environment}_${date.toISOString().replace(/\.\d{3}Z$/, 'Z').replaceAll(':', '-')}_run-${run}_attempt-${attempt}.dump`;
}
export function retention(keys: string[], prefix: string, environment: string, count: number) {
  if (!Number.isSafeInteger(count) || count < 1 || !prefix.endsWith('/') || !['prod', 'staging'].includes(environment)) throw new BackupError('RETENTION_CONFIG');
  const pattern = new RegExp(`^flowboard_${environment}_(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}Z)_run-(\\d+)_attempt-([1-9]\\d*)\\.dump$`);
  const entries = [...new Set(keys)].flatMap(key => {
    if (!key.startsWith(prefix)) return [];
    const m = pattern.exec(key.slice(prefix.length));
    if (!m) return [];
    const iso = m[1].replace(/T(\d{2})-(\d{2})-(\d{2})Z$/, 'T$1:$2:$3Z');
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso.replace('Z', '.000Z')) return [];
    return [{ key, timestamp: m[1], run: BigInt(m[2]), attempt: BigInt(m[3]) }];
  });
  entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp) || (a.run === b.run ? 0 : a.run > b.run ? -1 : 1)
    || (a.attempt === b.attempt ? 0 : a.attempt > b.attempt ? -1 : 1) || b.key.localeCompare(a.key));
  return { keep: entries.slice(0, count).map(e => e.key), remove: entries.slice(count).map(e => e.key) };
}
export async function retry<T>(operation: () => Promise<T>, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {
  for (let i = 0; ; i++) {
    try { return await operation(); } catch (error) {
      if (!(error instanceof BackupError) || !error.transient || i >= 2) throw error;
      await sleep(250 * 2 ** i + Math.random() * 200);
    }
  }
}
