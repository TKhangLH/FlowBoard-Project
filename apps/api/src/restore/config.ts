import { BackupError } from '../backup/core.js';

const runtimeKeys = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP'] as const;
export const storageConnectionKeys = ['BACKUP_STORAGE_ENDPOINT', 'BACKUP_STORAGE_BUCKET', 'ATTACHMENT_BUCKET',
  'BACKUP_STORAGE_PREFIX', 'BACKUP_ENVIRONMENT', 'BACKUP_ENCRYPTION_KEY_REF',
  'PBI036_STORAGE_PUBLISHABLE_KEY', 'PBI036_STORAGE_ACCESS_TOKEN'] as const;
const storageKeys = [...storageConnectionKeys, 'RESTORE_TEST_EMAIL', 'RESTORE_TEST_PASSWORD'] as const;

// No dotenv, libpq defaults, shared database opt-ins, NODE_OPTIONS or remote DB URLs.
export function isolatedEnvironment(input: NodeJS.ProcessEnv, storage: boolean): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const key of [...runtimeKeys, ...(storage ? storageKeys : [])]) if (input[key]) result[key] = input[key];
  return result;
}

export function storageConfiguration(env: NodeJS.ProcessEnv) {
  const required = (key: string) => {
    const value = env[key];
    if (!value || value.trim() !== value) throw new BackupError('CONFIGURATION');
    return value;
  };
  try {
    const endpoint = new URL(required('BACKUP_STORAGE_ENDPOINT'));
    const bucket = required('BACKUP_STORAGE_BUCKET'), attachments = required('ATTACHMENT_BUCKET');
    const prefix = required('BACKUP_STORAGE_PREFIX'), environment = required('BACKUP_ENVIRONMENT');
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
      || !/^[a-zA-Z0-9_-]+$/.test(bucket) || bucket === attachments
      || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(prefix) || !['prod', 'staging'].includes(environment)
      || env.BACKUP_ENCRYPTION_KEY_REF) throw new BackupError('CONFIGURATION');
    const publishableKey = required('PBI036_STORAGE_PUBLISHABLE_KEY');
    const accessToken = required('PBI036_STORAGE_ACCESS_TOKEN');
    if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
      || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)) throw new BackupError('CONFIGURATION');
    // Reject a non-user token early. Supabase validates the signature and effective RLS permissions.
    const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8')) as {
      role?: unknown; sub?: unknown;
    } | null;
    if (claims?.role !== 'authenticated' || typeof claims.sub !== 'string'
      || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(claims.sub)) throw new BackupError('CONFIGURATION');
    return { endpoint: endpoint.origin, bucket, credentials: { publishableKey, accessToken },
      source: { prefix: `${prefix}/${environment}/`, environment } };
  } catch { throw new BackupError('CONFIGURATION'); }
}

const launcherStages = ['temporary scope', 'PostgreSQL version', 'initdb', 'allocate loopback port',
  'pg_ctl start', 'cluster process identity', 'cluster SQL identity', 'create disposable database',
  'storage drill', 'fixture integration', 'safety integration', 'close database pool', 'cleanup'] as const;
const launcherCodes = ['UNSAFE_DESTINATION', 'DESTINATION_UNAVAILABLE', 'PROCESS_INSPECTION_TIMEOUT', 'PROCESS_INSPECTION_FAILED',
  'STEP_FAILED', 'STEP_TIMEOUT', 'CLEANUP_FAILED', 'INVALID_RESTORE_REPORT'] as const;
const cleanupStates = ['VERIFIED', 'NOT_CREATED', 'UNVERIFIED'] as const;
export type LauncherFailure = { status: 'FAIL'; stage: typeof launcherStages[number];
  code: typeof launcherCodes[number]; cleanup: typeof cleanupStates[number] };

// Only accept exact, allowlisted reports; never relay raw child stdout/stderr.
export function childOutput(stdout: string): LauncherFailure | { status: 'FAIL' | 'BLOCKED'; code: string } | undefined {
  try {
    const value = JSON.parse(stdout);
    if (!value) return;
    const keys = Object.keys(value).sort().join(',');
    if (keys === 'cleanup,code,stage,status' && value.status === 'FAIL' && launcherStages.includes(value.stage)
      && launcherCodes.includes(value.code) && cleanupStates.includes(value.cleanup)) return value;
    if (keys === 'code,status' && ['FAIL', 'BLOCKED'].includes(value.status)
      && ['CONFIGURATION', 'UNSAFE_DESTINATION', 'DESTINATION_UNAVAILABLE', 'DESTINATION_NOT_EMPTY'].includes(value.code)) return value;
  } catch { /* Untrusted output is discarded. */ }
}
