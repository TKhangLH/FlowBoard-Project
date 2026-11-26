import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import {
  AVATAR_STORAGE_UNAVAILABLE_MESSAGE,
  AvatarStorageError,
  SupabaseAvatarStorage,
  readAvatarStorageConfig,
} from '../src/users/avatar-storage.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

const SUPABASE_URL = 'https://demo-project.supabase.co';
const SERVICE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.demo-service-role-key';

const SAMPLE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const SAMPLE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00]);
const SAMPLE_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 '),
]);

let passwords: Awaited<ReturnType<typeof createPasswords>>;
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  passwords = await createPasswords(config().argon2);
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

function buildMultipartPayload(filename: string, contentType: string, content: Buffer) {
  const boundary = '----FlowBoardAvatarSupabaseTest';
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([header, content, footer]),
  };
}

function createFakeSupabaseFetcher(options?: { failUpload?: boolean }) {
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();
  const deletedPrefixes: string[] = [];

  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';

    if (method === 'POST' && url.startsWith(`${SUPABASE_URL}/storage/v1/object/avatars/`)) {
      if (options?.failUpload) {
        return new Response(JSON.stringify({ message: 'Storage down' }), { status: 500 });
      }
      const key = url.slice(`${SUPABASE_URL}/storage/v1/object/avatars/`.length);
      const headers = new Headers(init?.headers);
      const bytes = Buffer.from(init?.body as Uint8Array);
      objects.set(key, { bytes, contentType: headers.get('content-type') ?? '' });
      return new Response(JSON.stringify({ Key: `avatars/${key}` }), { status: 200 });
    }

    if (method === 'DELETE' && url === `${SUPABASE_URL}/storage/v1/object/avatars`) {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { prefixes?: string[] };
      for (const prefix of parsed.prefixes ?? []) {
        deletedPrefixes.push(prefix);
        objects.delete(prefix);
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  });

  return {
    objects,
    deletedPrefixes,
    fetcher: fetcher as unknown as typeof fetch,
  };
}

describe('Avatar Supabase Storage', () => {
  it('readAvatarStorageConfig mặc định data-url ở local và supabase (bucket avatars) ở production/Render', () => {
    expect(readAvatarStorageConfig({ NODE_ENV: 'development' })).toEqual({
      provider: 'data-url',
      bucket: 'avatars',
    });

    expect(readAvatarStorageConfig({
      NODE_ENV: 'production',
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    })).toEqual({
      provider: 'supabase',
      supabaseUrl: SUPABASE_URL,
      serviceRoleKey: SERVICE_KEY,
      bucket: 'avatars',
    });

    expect(readAvatarStorageConfig({
      NODE_ENV: 'development',
      RENDER: 'true',
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
      AVATAR_BUCKET: 'user-avatars',
    })).toEqual({
      provider: 'supabase',
      supabaseUrl: SUPABASE_URL,
      serviceRoleKey: SERVICE_KEY,
      bucket: 'user-avatars',
    });

    expect(() => readAvatarStorageConfig({ NODE_ENV: 'production' }))
      .toThrow('Supabase avatar storage configuration required');
  });

  it('SupabaseAvatarStorage.initialize() xác thực bucket public và tự tạo bucket khi chưa tồn tại', async () => {
    const existingPublicFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: 'avatars', public: true }), { status: 200 }),
    ) as unknown as typeof fetch;
    const storage1 = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', existingPublicFetch);
    await expect(storage1.initialize()).resolves.toBeUndefined();

    const existingPrivateFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: 'avatars', public: false }), { status: 200 }),
    ) as unknown as typeof fetch;
    const storage2 = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', existingPrivateFetch);
    await expect(storage2.initialize()).rejects.toThrow('Avatar bucket must be public');

    const createCalls: Array<{ url: string; method: string; body?: string }> = [];
    const autoCreateFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      createCalls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (method === 'GET') {
        return new Response(JSON.stringify({ error: 'Bucket not found' }), { status: 404 });
      }
      return new Response(JSON.stringify({ name: 'avatars' }), { status: 200 });
    }) as unknown as typeof fetch;
    const storage3 = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', autoCreateFetch);
    await expect(storage3.initialize()).resolves.toBeUndefined();
    expect(createCalls).toHaveLength(2);
    expect(createCalls[1].method).toBe('POST');
    expect(JSON.parse(createCalls[1].body!)).toMatchObject({
      id: 'avatars',
      name: 'avatars',
      public: true,
      file_size_limit: 2 * 1024 * 1024,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
    });

    expect(() => new SupabaseAvatarStorage('http://insecure.supabase.co', SERVICE_KEY, 'avatars'))
      .toThrow('Invalid Supabase avatar storage configuration');
  });

  it('POST và DELETE /api/users/me/avatar lưu URL Supabase, dọn ảnh cũ và bỏ qua an toàn ảnh base64 cũ', async () => {
    const fake = createFakeSupabaseFetcher();
    const avatarStorage = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', fake.fetcher);
    const repo = new MemoryRepository();
    const user = fixtureUser(await passwords.hash('OldPass@123'));
    user.email = 'avatar-supabase@example.com';
    user.fullName = 'Avatar User';
    user.avatarUrl = `data:image/png;base64,${SAMPLE_PNG.toString('base64')}`;
    repo.users.set(user.id, user);

    const app = await buildApp({
      config: config(),
      repo,
      passwords,
      avatarStorage,
      now: () => new Date('2026-11-26T00:00:00Z'),
    });
    apps.push(app);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email: user.email, password: 'OldPass@123' },
    });
    const headers = { authorization: `Bearer ${loginRes.json().data.accessToken as string}` };

    // 1. Upload JPG lần đầu thay thế avatar base64 cũ -> lưu public HTTPS URL, KHÔNG gọi delete cho data URL cũ
    const jpgForm = buildMultipartPayload('me.jpg', 'image/jpeg', SAMPLE_JPEG);
    const firstUpload = await app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': jpgForm.contentType },
      payload: jpgForm.body,
    });
    expect(firstUpload.statusCode).toBe(200);
    const firstUrl = firstUpload.json().data.avatarUrl as string;
    expect(firstUrl).toMatch(
      new RegExp(`^https://demo-project\\.supabase\\.co/storage/v1/object/public/avatars/users/${user.id}/[a-f0-9-]+\\.jpg$`),
    );
    expect(fake.objects.size).toBe(1);
    expect(fake.deletedPrefixes).toHaveLength(0);

    // 2. Upload WEBP thay thế -> lưu URL mới và xóa object JPG cũ trên Supabase
    const secondUpload = await app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers,
      payload: { dataUrl: `data:image/webp;base64,${SAMPLE_WEBP.toString('base64')}` },
    });
    expect(secondUpload.statusCode).toBe(200);
    const secondUrl = secondUpload.json().data.avatarUrl as string;
    expect(secondUrl).toMatch(/\.webp$/);
    expect(secondUrl).not.toBe(firstUrl);
    expect(fake.objects.size).toBe(1);
    expect(fake.deletedPrefixes).toHaveLength(1);
    expect(firstUrl.endsWith(fake.deletedPrefixes[0])).toBe(true);

    // 3. DELETE /api/users/me/avatar -> xóa object trên Supabase và đặt avatarUrl = null
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: '/api/users/me/avatar',
      headers,
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().data.avatarUrl).toBeNull();
    expect(fake.objects.size).toBe(0);
    expect(fake.deletedPrefixes).toHaveLength(2);
    expect(secondUrl.endsWith(fake.deletedPrefixes[1])).toBe(true);
  });

  it('Tự xóa file vừa upload nếu lưu DB thất bại và trả 503 khi Supabase Storage lỗi', async () => {
    const fake = createFakeSupabaseFetcher();
    const avatarStorage = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', fake.fetcher);
    const repo = new MemoryRepository();
    const user = fixtureUser(await passwords.hash('OldPass@123'));
    user.email = 'rollback@example.com';
    repo.users.set(user.id, user);

    let failNextUpdate = false;
    const wrappedRepo: typeof repo = Object.assign(Object.create(Object.getPrototypeOf(repo)), repo, {
      async transaction<T>(fn: Parameters<MemoryRepository['transaction']>[0]): Promise<T> {
        return repo.transaction(async tx => {
          const wrappedTx = {
            ...tx,
            async updateProfile(...args: Parameters<NonNullable<typeof tx.updateProfile>>) {
              if (failNextUpdate) {
                failNextUpdate = false;
                throw new Error('Simulated DB error');
              }
              return tx.updateProfile!(...args);
            },
          };
          return fn(wrappedTx);
        });
      },
    });

    const appConfig = config();
    const app = await buildApp({
      config: appConfig,
      repo: wrappedRepo,
      passwords,
      avatarStorage,
      now: () => new Date('2026-11-26T00:00:00Z'),
    });
    apps.push(app);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email: user.email, password: 'OldPass@123' },
    });
    const headers = { authorization: `Bearer ${loginRes.json().data.accessToken as string}` };

    // DB lỗi sau khi upload -> phải xóa file mới upload (chống file mồ côi)
    failNextUpdate = true;
    const pngForm = buildMultipartPayload('avatar.png', 'image/png', SAMPLE_PNG);
    const failedDbRes = await app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': pngForm.contentType },
      payload: pngForm.body,
    });
    expect(failedDbRes.statusCode).toBe(500);
    expect(fake.objects.size).toBe(0);
    expect(fake.deletedPrefixes).toHaveLength(1);

    // Supabase Storage upload lỗi -> trả 503
    const failingFake = createFakeSupabaseFetcher({ failUpload: true });
    const failingStorage = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', failingFake.fetcher);
    const app2 = await buildApp({
      config: appConfig,
      repo,
      passwords,
      avatarStorage: failingStorage,
      now: () => new Date('2026-11-26T00:00:00Z'),
    });
    apps.push(app2);

    const storageErrRes = await app2.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': pngForm.contentType },
      payload: pngForm.body,
    });
    expect(storageErrRes.statusCode).toBe(503);
    expect(storageErrRes.json().error.message).toBe(AVATAR_STORAGE_UNAVAILABLE_MESSAGE);
    expect(new AvatarStorageError().statusCode).toBe(503);
  });
});
