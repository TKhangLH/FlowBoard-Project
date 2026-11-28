import { createHash } from 'node:crypto';
import { BackupError, retry, retention } from './core.js';
import type { BackupStorage, Manifest } from './runner.js';
const markerSuffix = '.verified.json';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type StorageCredentials = string | { publishableKey: string; accessToken: string };
export class SupabaseBackupStorage implements BackupStorage {
  constructor(private endpoint: string, private credentials: StorageCredentials, private bucket: string,
    private prefix: string, private environment: string, private fetcher: typeof fetch = fetch,
    private sleep?: (ms: number) => Promise<void>) {}
  private owned(key: string) {
    const archive = key.endsWith(markerSuffix) ? key.slice(0, -markerSuffix.length) : key;
    if (retention([archive], this.prefix, this.environment, 1).keep.length !== 1) throw new BackupError('OBJECT_SCOPE');
  }
  private headers(initial?: HeadersInit) {
    const headers = new Headers(initial);
    const credentials = this.credentials;
    if (typeof credentials !== 'string') {
      headers.set('apikey', credentials.publishableKey);
      headers.set('authorization', `Bearer ${credentials.accessToken}`);
      return headers;
    }
    headers.set('apikey', credentials);
    // New Supabase secret keys are not JWTs. Legacy keys retain their Bearer contract.
    if (credentials.startsWith('sb_secret_')) headers.delete('authorization');
    else headers.set('authorization', `Bearer ${credentials}`);
    return headers;
  }
  private async request(path: string, init: RequestInit = {}, missing = false, retryRequest = true): Promise<Response> {
    const operation = async () => {
      try {
        const response = await this.fetcher(`${this.endpoint}/storage/v1/${path}`, { ...init, redirect: 'error',
          signal: AbortSignal.timeout(30000), headers: this.headers(init.headers) });
        if (missing && response.status === 404) return response;
        if (missing && response.status === 400 && init.method === 'HEAD') {
          const probe = await this.fetcher(`${this.endpoint}/storage/v1/${path.replace('object/authenticated/', 'object/info/authenticated/')}`,
            { redirect: 'error', signal: AbortSignal.timeout(30000), headers: this.headers() });
          if (probe.status === 400 || probe.status === 404) {
            const detail = await probe.json();
            if (String(detail.statusCode) === '404' && ['NoSuchKey', 'not_found'].includes(detail.error)) return new Response(null, { status: 404 });
          } else if (!probe.ok) {
            throw new BackupError(`HTTP_${probe.status}`, probe.status === 429 || probe.status >= 500);
          }
        }
        if (!response.ok) throw new BackupError(`HTTP_${response.status}`, response.status === 429 || response.status >= 500);
        return response;
      } catch (error) {
        if (error instanceof BackupError) throw error;
        throw new BackupError('STORAGE_NETWORK', true);
      }
    };
    return retryRequest ? retry(operation, this.sleep) : operation();
  }
  private objectPath(key: string) { this.owned(key); return `object/authenticated/${this.bucket}/${key}`; }
  async initialize() {
    const data = await (await this.request(`bucket/${this.bucket}`)).json();
    if (data.public !== false) throw new BackupError('PRIVATE_BUCKET_REQUIRED');
  }
  // Read-only PBI-036 access; uses the same scoped private routes and retry policy.
  async readManifest(key: string): Promise<unknown> {
    return (await this.request(this.objectPath(key + markerSuffix))).json();
  }
  async download(key: string): Promise<Buffer> {
    return Buffer.from(await (await this.request(this.objectPath(key))).arrayBuffer());
  }
  async upload(key: string, bytes: Buffer) {
    this.owned(key);
    await retry(async () => {
      // A timed-out POST may already have committed. Read before retry; never overwrite.
      const existing = await this.request(this.objectPath(key), { method: 'HEAD' }, true);
      if (existing.status !== 404) {
        const remote = new Uint8Array(await (await this.request(this.objectPath(key))).arrayBuffer());
        if (remote.length !== bytes.length || hash(remote) !== hash(bytes)) throw new BackupError('OBJECT_COLLISION');
        return;
      }
      try {
        await this.request(`object/${this.bucket}/${key}`, { method: 'POST', body: new Uint8Array(bytes),
          headers: { 'content-type': key.endsWith(markerSuffix) ? 'application/json' : 'application/octet-stream', 'x-upsert': 'false' } }, false, false);
      } catch (error) {
        // A conflict after ambiguous transport success is reconciled by the next read.
        if (error instanceof BackupError && [ 'HTTP_409', 'HTTP_400' ].includes(error.code)) {
          const remote = await this.request(this.objectPath(key), {}, true);
          if (remote.status !== 404) {
            const content = new Uint8Array(await remote.arrayBuffer());
            if (content.length === bytes.length && hash(content) === hash(bytes)) return;
          }
        }
        throw error;
      }
    }, this.sleep);
  }
  async verify(key: string, manifest: Manifest) {
    const head = await this.request(this.objectPath(key), { method: 'HEAD' });
    if (head.headers.get('content-length') !== String(manifest.archiveBytes)) throw new BackupError('OBJECT_SIZE');
    const content = new Uint8Array(await (await this.request(this.objectPath(key))).arrayBuffer());
    if (content.length !== manifest.archiveBytes || hash(content) !== manifest.sha256) throw new BackupError('OBJECT_CHECKSUM');
  }
  async mark(key: string, manifest: Manifest) {
    const bytes = Buffer.from(JSON.stringify(manifest));
    await this.upload(key + markerSuffix, bytes);
    const remote = await (await this.request(this.objectPath(key + markerSuffix))).text();
    if (remote !== bytes.toString()) throw new BackupError('MARKER_VERIFY');
  }
  async verifiedKeys() {
    const names = new Set<string>();
    // Stable name ordering; all pages must finish before any deletion is possible.
    for (let offset = 0; ; offset += 100) {
      if (offset >= 100000) throw new BackupError('LIST_LIMIT');
      const page: unknown = await (await this.request(`object/list/${this.bucket}`, { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefix: this.prefix, offset, limit: 100, sortBy: { column: 'name', order: 'asc' } }) })).json();
      if (!Array.isArray(page) || page.length > 100) throw new BackupError('LIST_INVALID');
      for (const item of page) {
        if (!item || typeof item.name !== 'string' || names.has(item.name) || item.name.includes('/')) throw new BackupError('LIST_INVALID');
        names.add(item.name);
      }
      if (page.length < 100) break;
    }
    const archives = retention([...names].map(name => this.prefix + name), this.prefix, this.environment, Number.MAX_SAFE_INTEGER).keep;
    const verified: string[] = [];
    for (const key of archives) {
      if (!names.has(key.slice(this.prefix.length) + markerSuffix)) continue;
      const m = await (await this.request(this.objectPath(key + markerSuffix))).json();
      if (m.schemaVersion !== 1 || m.key !== key || m.status !== 'verified' || m.archiveFormat !== 'pg_dump-custom' || m.encrypted !== false
        || !Number.isSafeInteger(m.archiveBytes) || m.archiveBytes < 1 || !/^[a-f0-9]{64}$/.test(m.sha256)) throw new BackupError('MARKER_INVALID');
      const head = await this.request(this.objectPath(key), { method: 'HEAD' });
      if (head.headers.get('content-length') !== String(m.archiveBytes)) throw new BackupError('OBJECT_SIZE');
      verified.push(key);
    }
    return verified;
  }
  async remove(key: string) {
    this.owned(key);
    await this.request(`object/${this.bucket}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: [key] }) });
    const head = await this.request(this.objectPath(key), { method: 'HEAD' }, true);
    if (head.status !== 404) throw new BackupError('DELETE_NOT_CONFIRMED');
    await this.request(`object/${this.bucket}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: [key + markerSuffix] }) });
  }
}
