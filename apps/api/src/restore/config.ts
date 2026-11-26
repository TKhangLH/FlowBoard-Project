import { BackupError } from '../backup/core.js';

const runtimeKeys = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP'] as const;
const storageKeys = ['BACKUP_STORAGE_ENDPOINT', 'BACKUP_STORAGE_TOKEN', 'BACKUP_STORAGE_BUCKET',
  'ATTACHMENT_BUCKET', 'BACKUP_STORAGE_PREFIX', 'BACKUP_ENVIRONMENT', 'BACKUP_ENCRYPTION_KEY_REF',
  'RESTORE_TEST_EMAIL', 'RESTORE_TEST_PASSWORD'] as const;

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
    return { endpoint: endpoint.origin, bucket, token: required('BACKUP_STORAGE_TOKEN'), source: { prefix: `${prefix}/${environment}/`, environment } };
  } catch { throw new BackupError('CONFIGURATION'); }
}

// Only accept the exact safe failure envelope; never relay raw child stdout/stderr.
export function childOutput(stdout: string): { status: 'FAIL' | 'BLOCKED'; code: string } | undefined {
  try {
    const value = JSON.parse(stdout);
    if (value && Object.keys(value).sort().join(',') === 'code,status' && ['FAIL', 'BLOCKED'].includes(value.status)
      && ['CONFIGURATION', 'UNSAFE_DESTINATION', 'DESTINATION_UNAVAILABLE', 'DESTINATION_NOT_EMPTY'].includes(value.code)) return value;
  } catch { /* Untrusted output is discarded. */ }
}
