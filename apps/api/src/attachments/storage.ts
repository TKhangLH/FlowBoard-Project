import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { AttachmentError, type StorageProvider, type UrlOptions } from './contracts.js';
import { DEFAULT_MIMES } from './validation.js';

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
function assertKey(key: string) { if (!new RegExp(`^cards/${uuid}/(?:covers/)?${uuid}$`).test(key)) throw new Error('Invalid storage key'); }
const unavailable = () => new AttachmentError(503, 'STORAGE_UNAVAILABLE', 'Không thể xử lý file. Vui lòng thử lại sau.');
function origin(value: string): string {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return url.origin;
  } catch { throw new Error('Invalid attachment base URL'); }
}
function assertTtl(ttl: number) {
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 300) throw new Error('Invalid attachment URL TTL');
}
async function storageJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json();
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
    return value as Record<string, unknown>;
  } catch { throw unavailable(); }
}
export function readStorageConfig(env: NodeJS.ProcessEnv) {
  const provider = env.ATTACHMENT_STORAGE ?? (env.NODE_ENV === 'production' ? 'supabase' : 'local');
  if (!['local', 'supabase'].includes(provider) || (provider === 'local' && (!['development', 'test'].includes(env.NODE_ENV ?? 'development') || env.RENDER))) {
    throw new Error('Durable private attachment storage required');
  }
  const allowedMimes = (env.ATTACHMENT_ALLOWED_MIMES ?? DEFAULT_MIMES.join(',')).split(',').map(s => s.trim());
  if (!allowedMimes.length || allowedMimes.some(m => !DEFAULT_MIMES.includes(m))) throw new Error('Unsupported attachment MIME configuration');
  if (provider === 'supabase' && (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.ATTACHMENT_BUCKET)) {
    throw new Error('Private Supabase attachment storage configuration required');
  }
  const baseUrl = origin(env.ATTACHMENT_BASE_URL ?? `http://localhost:${env.PORT ?? '3001'}`);
  return { provider, allowedMimes, baseUrl, directory: resolve(env.ATTACHMENT_LOCAL_DIR ?? '.cache/attachments'),
    supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY, bucket: env.ATTACHMENT_BUCKET };
}

export class LocalStorageProvider implements StorageProvider {
  private secret = randomBytes(32);
  constructor(private root: string, private baseUrl: string, private now = Date.now) {
    this.root = resolve(root); this.baseUrl = origin(baseUrl);
  }
  private path(key: string) { assertKey(key); return resolve(this.root, ...key.split('/')); }
  async put({ key, bytes }: { key: string; bytes: Buffer; contentType: string }) {
    const path = this.path(key); await mkdir(dirname(path), { recursive: true }); await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  }
  async delete(key: string) {
    try { await unlink(this.path(key)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw unavailable(); }
  }
  async getSignedUrl(key: string, ttl: number, options: UrlOptions) {
    assertKey(key); assertTtl(ttl);
    const payload = Buffer.from(JSON.stringify({ key, expires: this.now() + ttl * 1000, ...options })).toString('base64url');
    const signature = createHmac('sha256', this.secret).update(payload).digest('base64url');
    return `${this.baseUrl.replace(/\/$/, '')}/files/attachments/${payload}.${signature}`;
  }
  async readSigned(token: string): Promise<{ bytes: Buffer; filename: string; mimeType: string; download: boolean }> {
    try {
      const [payload, signature, extra] = token.split('.');
      if (extra || !/^[A-Za-z0-9_-]+$/.test(payload ?? '') || !/^[A-Za-z0-9_-]+$/.test(signature ?? '')) throw new Error();
      const expected = createHmac('sha256', this.secret).update(payload).digest();
      const actual = Buffer.from(signature, 'base64url');
      if (actual.toString('base64url') !== signature || actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error();
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
      if (!Number.isFinite(data.expires) || data.expires <= this.now()) throw new Error();
      return { bytes: await readFile(this.path(data.key)), filename: data.filename, mimeType: data.mimeType, download: data.download };
    } catch { throw new AttachmentError(404, 'FILE_URL_INVALID', 'Đường dẫn không hợp lệ hoặc đã hết hạn.'); }
  }
}

export class SupabaseStorageProvider implements StorageProvider {
  constructor(private baseUrl: string, private credential: string, private bucket: string, private fetcher: typeof fetch = fetch) {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password || !/^[a-zA-Z0-9_-]+$/.test(bucket)) throw new Error('Invalid private storage configuration');
    this.baseUrl = url.origin;
  }
  private async request(path: string, init: RequestInit = {}) {
    try {
      const response = await this.fetcher(`${this.baseUrl}/storage/v1/${path}`, { ...init, redirect: 'error',
        signal: AbortSignal.timeout(30000), headers: { ...init.headers, authorization: `Bearer ${this.credential}`, apikey: this.credential } });
      if (!response.ok) throw unavailable();
      return response;
    } catch { throw unavailable(); }
  }
  async initialize() {
    const response = await this.request(`bucket/${this.bucket}`);
    const bucket = await storageJson(response);
    if (bucket.public !== false) throw new Error('Attachment bucket must be private');
  }
  async put({ key, bytes, contentType }: { key: string; bytes: Buffer; contentType: string }) {
    assertKey(key);
    await this.request(`object/${this.bucket}/${key}`, { method: 'POST', body: new Uint8Array(bytes), headers: { 'content-type': contentType, 'x-upsert': 'false' } });
  }
  async getSignedUrl(key: string, ttl: number, options: UrlOptions) {
    assertKey(key); assertTtl(ttl);
    const result = await this.request(`object/sign/${this.bucket}/${key}`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: ttl }) });
    const data = await storageJson(result);
    if (typeof data.signedURL !== 'string' || !data.signedURL.startsWith('/object/sign/')) throw unavailable();
    const url = new URL(`${this.baseUrl}/storage/v1${data.signedURL}`);
    if (options.download) url.searchParams.set('download', options.filename);
    return url.toString();
  }
  async delete(key: string) {
    assertKey(key);
    // Batch removal is idempotent for missing objects in Supabase Storage.
    await this.request(`object/${this.bucket}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: [key] }) });
  }
}
