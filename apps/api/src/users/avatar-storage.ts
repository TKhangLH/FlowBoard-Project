import { randomUUID } from 'node:crypto';
import { AVATAR_MAX_BYTES, type SupportedAvatarMime } from './avatar.js';

export const AVATAR_STORAGE_UNAVAILABLE_MESSAGE = 'Không thể lưu ảnh đại diện. Vui lòng thử lại sau.';
export const DEFAULT_AVATAR_BUCKET = 'avatars';
export const REQUIRED_AVATAR_MIME_TYPES: readonly SupportedAvatarMime[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const AVATAR_MIME_EXTENSIONS: Record<SupportedAvatarMime, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const SAFE_SEGMENT = /^[a-zA-Z0-9_-]+$/;
const MANAGED_KEY_PATTERN = /^users\/[a-zA-Z0-9_-]+\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(?:jpg|png|webp)$/;

export class AvatarStorageError extends Error {
  constructor(
    public readonly statusCode: 503 = 503,
    message = AVATAR_STORAGE_UNAVAILABLE_MESSAGE,
  ) {
    super(message);
    this.name = 'AvatarStorageError';
  }
}

export interface AvatarUploadInput {
  userId: string;
  buffer: Buffer;
  mimeType: SupportedAvatarMime;
}

export interface AvatarStorage {
  isManagedUrl(url: string): boolean;
  upload(input: AvatarUploadInput): Promise<{ url: string }>;
  deleteByUrl(url: string): Promise<void>;
}

export class DataUrlAvatarStorage implements AvatarStorage {
  isManagedUrl(_url: string): boolean {
    return false;
  }

  async upload({ buffer, mimeType }: AvatarUploadInput): Promise<{ url: string }> {
    return { url: `data:${mimeType};base64,${buffer.toString('base64')}` };
  }

  async deleteByUrl(_url: string): Promise<void> {}
}

export interface AvatarStorageConfig {
  provider: 'data-url' | 'supabase';
  supabaseUrl?: string;
  serviceRoleKey?: string;
  bucket: string;
}

export function readAvatarStorageConfig(env: NodeJS.ProcessEnv): AvatarStorageConfig {
  const explicit = env.AVATAR_STORAGE?.trim();
  const inferredProvider = explicit
    || (env.ATTACHMENT_STORAGE === 'supabase' || env.NODE_ENV === 'production' || Boolean(env.RENDER)
      ? 'supabase'
      : 'data-url');

  const bucket = (env.AVATAR_BUCKET ?? DEFAULT_AVATAR_BUCKET).trim();
  if (!SAFE_SEGMENT.test(bucket)) {
    throw new Error('Invalid avatar bucket name');
  }

  if (inferredProvider === 'data-url' || inferredProvider === 'local') {
    return { provider: 'data-url', bucket };
  }

  if (inferredProvider !== 'supabase') {
    throw new Error('Unsupported avatar storage provider');
  }

  const supabaseUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase avatar storage configuration required');
  }

  return {
    provider: 'supabase',
    supabaseUrl,
    serviceRoleKey,
    bucket,
  };
}

async function readJsonObject(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.json();
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isMimeAllowed(allowedList: readonly string[], target: SupportedAvatarMime): boolean {
  return allowedList.some(entry => {
    const normalized = entry.trim().toLowerCase();
    return normalized === target || normalized === 'image/*' || normalized === '*/*';
  });
}

export class SupabaseAvatarStorage implements AvatarStorage {
  private readonly originUrl: string;
  private readonly publicPrefix: string;

  constructor(
    baseUrl: string,
    private readonly credential: string,
    private readonly bucket = DEFAULT_AVATAR_BUCKET,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const url = new URL(baseUrl);
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || !SAFE_SEGMENT.test(bucket)
      || !credential.trim()
    ) {
      throw new Error('Invalid Supabase avatar storage configuration');
    }
    this.originUrl = url.origin;
    this.publicPrefix = `${this.originUrl}/storage/v1/object/public/${this.bucket}/`;
  }

  private async rawRequest(path: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await this.fetcher(`${this.originUrl}/storage/v1/${path}`, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          ...init.headers,
          authorization: `Bearer ${this.credential}`,
          apikey: this.credential,
        },
      });
    } catch {
      throw new AvatarStorageError();
    }
  }

  private assertCompatibleBucketConfig(data: Record<string, unknown> | null): void {
    if (!data) {
      throw new Error(`Invalid Supabase avatar bucket '${this.bucket}' configuration: bucket metadata is invalid`);
    }

    const issues: string[] = [];

    if (data.public !== true) {
      issues.push('public must be true');
    }

    const fileSizeLimit = data.file_size_limit;
    if (fileSizeLimit !== null && fileSizeLimit !== undefined) {
      if (typeof fileSizeLimit !== 'number' || !Number.isFinite(fileSizeLimit) || fileSizeLimit < AVATAR_MAX_BYTES) {
        issues.push(
          `file_size_limit (${String(fileSizeLimit)}) must be unset (null) or at least ${AVATAR_MAX_BYTES} bytes (2 MiB)`,
        );
      }
    }

    const allowedMimeTypes = data.allowed_mime_types;
    if (allowedMimeTypes !== null && allowedMimeTypes !== undefined) {
      if (!Array.isArray(allowedMimeTypes) || allowedMimeTypes.some(item => typeof item !== 'string')) {
        issues.push(
          `allowed_mime_types must be unset (null) or include ${REQUIRED_AVATAR_MIME_TYPES.join(', ')}`,
        );
      } else {
        const missing = REQUIRED_AVATAR_MIME_TYPES.filter(
          mime => !isMimeAllowed(allowedMimeTypes as string[], mime),
        );
        if (missing.length > 0) {
          issues.push(
            `allowed_mime_types is missing required formats: ${missing.join(', ')} (must allow ${REQUIRED_AVATAR_MIME_TYPES.join(', ')} or be unset)`,
          );
        }
      }
    }

    if (issues.length > 0) {
      throw new Error(`Invalid Supabase avatar bucket '${this.bucket}' configuration: ${issues.join('; ')}`);
    }
  }

  async initialize(): Promise<void> {
    const existing = await this.rawRequest(`bucket/${this.bucket}`);
    if (existing.ok) {
      this.assertCompatibleBucketConfig(await readJsonObject(existing));
      return;
    }

    if (existing.status === 400 || existing.status === 404) {
      const created = await this.rawRequest('bucket', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: this.bucket,
          name: this.bucket,
          public: true,
          file_size_limit: AVATAR_MAX_BYTES,
          allowed_mime_types: [...REQUIRED_AVATAR_MIME_TYPES],
        }),
      });
      if (created.ok) return;

      if (created.status === 409) {
        const recheck = await this.rawRequest(`bucket/${this.bucket}`);
        if (!recheck.ok) {
          throw new Error('Failed to verify Supabase avatar bucket after creation conflict');
        }
        this.assertCompatibleBucketConfig(await readJsonObject(recheck));
        return;
      }
      throw new Error('Failed to initialize Supabase avatar bucket');
    }

    throw new Error('Failed to verify Supabase avatar bucket');
  }

  extractManagedKey(url: string): string | null {
    if (!url.startsWith(this.publicPrefix)) return null;
    const key = url.slice(this.publicPrefix.length);
    return MANAGED_KEY_PATTERN.test(key) ? key : null;
  }

  isManagedUrl(url: string): boolean {
    return this.extractManagedKey(url) !== null;
  }

  async upload({ userId, buffer, mimeType }: AvatarUploadInput): Promise<{ url: string }> {
    if (!SAFE_SEGMENT.test(userId)) {
      throw new AvatarStorageError();
    }
    const ext = AVATAR_MIME_EXTENSIONS[mimeType];
    const key = `users/${userId}/${randomUUID()}.${ext}`;
    const response = await this.rawRequest(`object/${this.bucket}/${key}`, {
      method: 'POST',
      body: new Uint8Array(buffer),
      headers: {
        'content-type': mimeType,
        'cache-control': '3600',
        'x-upsert': 'false',
      },
    });
    if (!response.ok) {
      throw new AvatarStorageError();
    }
    return { url: `${this.publicPrefix}${key}` };
  }

  async deleteByUrl(url: string): Promise<void> {
    const key = this.extractManagedKey(url);
    if (!key) return;
    const response = await this.rawRequest(`object/${this.bucket}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prefixes: [key] }),
    });
    if (!response.ok) {
      throw new AvatarStorageError();
    }
  }
}
