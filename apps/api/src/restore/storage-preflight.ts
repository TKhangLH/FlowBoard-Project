import { BackupError, retention } from '../backup/core.js';
import { SupabaseBackupStorage } from '../backup/storage.js';
import { checkArchive, latest } from './core.js';
import { storageConfiguration, storageConnectionKeys } from './config.js';
import { inspectStorageArchive } from './storage-archive.js';
import { isSupportedExtension, UnsupportedArchiveExtensions } from './extensions.js';

const endpoint = 'https://uqmlelsmgadoxhnxgcck.supabase.co';
const bucket = 'flowboard-db-backups';
const prefix = 'database-backups/staging/';
const maxArchiveBytes = 256 * 1024 * 1024;
const environmentKeys = ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', ...storageConnectionKeys,
  'PBI036_STORAGE_PROJECT_APPROVAL_REF', 'PBI036_STORAGE_CREDENTIAL_APPROVAL_REF', 'PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF',
  'PBI036_STORAGE_SECURE_DELIVERY_REF', 'PBI036_STORAGE_NETWORK_APPROVAL_REF', 'PBI036_PREFLIGHT_PG_BIN'] as const;
const evidenceKeys = ['PBI036_STORAGE_PROJECT_APPROVAL_REF', 'PBI036_STORAGE_CREDENTIAL_APPROVAL_REF',
  'PBI036_STORAGE_PRIVATE_BUCKET_APPROVAL_REF', 'PBI036_STORAGE_SECURE_DELIVERY_REF'] as const;

export function preflightEnvironment(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const output: NodeJS.ProcessEnv = {};
  for (const key of environmentKeys) if (input[key]) output[key] = input[key];
  return output;
}

// Refs are operator attestations to reviewed evidence, never inferred from JWT claims/key shape.
// The operator must verify their contents externally; this process cannot prove actual ACL/RLS.
function approvedConfiguration(input: NodeJS.ProcessEnv, read: boolean) {
  const env = preflightEnvironment(input);
  const config = storageConfiguration(env);
  if (config.endpoint !== endpoint || config.bucket !== bucket || config.source.prefix !== prefix || config.source.environment !== 'staging') throw new BackupError('SOURCE_SCOPE');
  for (const key of [...evidenceKeys, ...(read ? ['PBI036_STORAGE_NETWORK_APPROVAL_REF'] : [])]) {
    if (!env[key] || !env[key]!.trim() || env[key]!.trim() !== env[key]) throw new BackupError('APPROVAL_REQUIRED');
  }
  const bin = env.PBI036_PREFLIGHT_PG_BIN;
  if (!bin || !bin.trim() || bin.trim() !== bin) throw new BackupError('CONFIGURATION');
  return { ...config, bin };
}

function allowedRequest(input: Parameters<typeof fetch>[0], init?: RequestInit) {
  try {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new Error();
    const url = new URL(String(input));
    if (url.origin !== endpoint || url.username || url.password || url.search || url.hash || url.pathname.includes('%')) throw new Error();
    const method = init?.method ?? 'GET';
    const path = url.pathname;
    if ([...new Headers(init?.headers).keys()].some(key => !['apikey', 'authorization', 'content-type'].includes(key))) throw new Error();
    if (method === 'POST' && path === `/storage/v1/object/list/${bucket}`) {
      if (typeof init?.body !== 'string') throw new Error();
      const body = JSON.parse(init.body);
      if (Object.keys(body).sort().join(',') !== 'limit,offset,prefix,sortBy' || body.prefix !== prefix || body.limit !== 100
        || !Number.isInteger(body.offset) || body.offset < 0 || body.offset >= 100000 || body.offset % 100 !== 0
        || JSON.stringify(body.sortBy) !== JSON.stringify({ column: 'name', order: 'asc' })) throw new Error();
      return 1024 * 1024;
    }
    if (init?.body !== undefined && init.body !== null) throw new Error();
    if (method === 'GET' && path === `/storage/v1/bucket/${bucket}`) return 64 * 1024;
    const start = `/storage/v1/object/authenticated/${bucket}/`;
    if (!path.startsWith(start) || !['GET', 'HEAD'].includes(method)) throw new Error();
    const name = path.slice(start.length), marker = name.endsWith('.verified.json');
    const archive = marker ? name.slice(0, -'.verified.json'.length) : name;
    // Reuse only PBI004's pure key parser/order, never its retention runner or writes.
    if (retention([archive], prefix, 'staging', 1).keep.length !== 1 || (marker && method !== 'GET')) throw new Error();
    return marker ? 256 * 1024 : maxArchiveBytes;
  } catch { throw new BackupError('STORAGE_READ_ONLY'); }
}

export function guardedStorageFetch(network: typeof fetch): typeof fetch {
  return async (input, init) => {
    const limit = allowedRequest(input, init);
    let response: Response;
    try { response = await network(input, { ...init, redirect: 'error' }); }
    catch { throw new BackupError('STORAGE_NETWORK'); }
    // Never expose response bodies/errors containing server data to reports.
    if (!response.ok) {
      await response.body?.cancel();
      return new Response(null, { status: response.status });
    }
    const length = response.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
      await response.body?.cancel(); throw new BackupError('STORAGE_SIZE_LIMIT');
    }
    if (init?.method === 'HEAD') return response;
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > limit) throw new BackupError('STORAGE_SIZE_LIMIT');
          chunks.push(chunk.value);
        }
      } catch (error) {
        await reader.cancel();
        throw error instanceof BackupError ? error : new BackupError('STORAGE_NETWORK');
      } finally { reader.releaseLock(); }
    }
    return new Response(Buffer.concat(chunks), { status: response.status, headers: response.headers });
  };
}

const safeCodes = new Set(['CONFIGURATION', 'SOURCE_SCOPE', 'APPROVAL_REQUIRED', 'STORAGE_READ_ONLY', 'STORAGE_NETWORK',
  'STORAGE_SIZE_LIMIT', 'PRIVATE_BUCKET_REQUIRED', 'NO_BACKUP', 'MARKER_INVALID', 'OBJECT_SIZE', 'LIST_INVALID', 'LIST_LIMIT',
  'OBJECT_SCOPE', 'ARCHIVE_SIZE', 'ARCHIVE_CHECKSUM', 'ARCHIVE_FORMAT', 'ARCHIVE_INSPECTION_FAILED', 'PG_VERSION_MISMATCH', 'CLEANUP_FAILED',
  'INTERNAL', 'PROCESS_FAILED', 'OFFLINE_CHECK_ONLY', 'ARCHIVE_VERIFIED', 'EXTENSION_UNSUPPORTED']);
type ExtensionDiagnostics = Pick<UnsupportedArchiveExtensions, 'unsupportedExtensions' | 'hasUnrecognizedExtensions'>;
export type StoragePreflightReport = { status: 'PASS' | 'FAIL' | 'BLOCKED' | 'READY_FOR_REAL_STORAGE_PREFLIGHT'; code: string }
  & Partial<ExtensionDiagnostics>;
export function preflightChildReport(stdout: string): StoragePreflightReport {
  try {
    const report = JSON.parse(stdout);
    const keys = report && Object.keys(report).sort().join(',');
    if (keys === 'code,hasUnrecognizedExtensions,status,unsupportedExtensions'
      && report.status === 'FAIL' && report.code === 'EXTENSION_UNSUPPORTED'
      && Array.isArray(report.unsupportedExtensions)
      && report.unsupportedExtensions.every(isSupportedExtension)
      && new Set(report.unsupportedExtensions).size === report.unsupportedExtensions.length
      && typeof report.hasUnrecognizedExtensions === 'boolean'
      && (report.unsupportedExtensions.length || report.hasUnrecognizedExtensions)) return report;
    if (keys === 'code,status'
      && ['PASS', 'FAIL', 'BLOCKED', 'READY_FOR_REAL_STORAGE_PREFLIGHT'].includes(report.status)
      && typeof report.code === 'string' && (safeCodes.has(report.code) || /^HTTP_[1-5]\d\d$/.test(report.code))
      && (report.status !== 'PASS' || report.code === 'ARCHIVE_VERIFIED')
      && (report.status !== 'READY_FOR_REAL_STORAGE_PREFLIGHT' || report.code === 'OFFLINE_CHECK_ONLY')) return report;
  } catch { /* Untrusted output is discarded. */ }
  return { status: 'FAIL', code: 'PROCESS_FAILED' };
}
export async function storagePreflight(input: NodeJS.ProcessEnv, options: {
  read?: boolean; fetcher?: typeof fetch; inspect?: typeof inspectStorageArchive; sleep?: (ms: number) => Promise<void>;
} = {}): Promise<StoragePreflightReport> {
  let configured = false;
  try {
    const config = approvedConfiguration(input, options.read === true);
    configured = true;
    if (!options.read) return { status: 'READY_FOR_REAL_STORAGE_PREFLIGHT', code: 'OFFLINE_CHECK_ONLY' };
    const adapter = new SupabaseBackupStorage(config.endpoint, config.credentials, config.bucket, config.source.prefix,
      config.source.environment, guardedStorageFetch(options.fetcher ?? fetch), options.sleep);
    await adapter.initialize();
    const key = latest(await adapter.verifiedKeys(), config.source.prefix, config.source.environment);
    const manifest = await adapter.readManifest(key);
    // Storage objects can change between discovery and validation. Do not download against a stale/broken marker.
    const marker = manifest as Record<string, unknown> | null;
    if (!marker || marker.schemaVersion !== 1 || marker.key !== key || marker.status !== 'verified'
      || marker.encrypted !== false || marker.archiveFormat !== 'pg_dump-custom' || !Number.isSafeInteger(marker.archiveBytes)
      || Number(marker.archiveBytes) < 1 || Number(marker.archiveBytes) > maxArchiveBytes
      || typeof marker.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(marker.sha256)) throw new BackupError('MARKER_INVALID');
    const bytes = await adapter.download(key);
    checkArchive(key, manifest, bytes);
    await (options.inspect ?? inspectStorageArchive)(bytes, config.bin);
    return { status: 'PASS', code: 'ARCHIVE_VERIFIED' };
  } catch (error) {
    if (error instanceof UnsupportedArchiveExtensions) {
      return { status: 'FAIL', code: error.code, unsupportedExtensions: error.unsupportedExtensions,
        hasUnrecognizedExtensions: error.hasUnrecognizedExtensions };
    }
    const code = error instanceof BackupError && (safeCodes.has(error.code) || /^HTTP_[1-5]\d\d$/.test(error.code)) ? error.code : 'INTERNAL';
    return { status: configured ? 'FAIL' : 'BLOCKED', code };
  }
}
