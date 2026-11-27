import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import { createRepository } from '../src/db/repository.js';
import {
  AVATAR_STORAGE_UNAVAILABLE_MESSAGE,
  AvatarStorageError,
  SupabaseAvatarStorage,
  readAvatarStorageConfig,
} from '../src/users/avatar-storage.js';
import { attachAvatarCleanup } from '../src/users/avatar-cleanup-runtime.js';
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

function createFakeSupabaseFetcher(options?: { failUpload?: boolean; failDeleteCount?: number }) {
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();
  const deletedPrefixes: string[] = [];
  let remainingDeleteFailures = options?.failDeleteCount ?? 0;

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
      if (remainingDeleteFailures > 0) {
        remainingDeleteFailures--;
        return new Response(JSON.stringify({ message: 'Supabase temporarily unavailable' }), { status: 503 });
      }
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
    setDeleteFailures: (count: number) => {
      remainingDeleteFailures = count;
    },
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

  it('SupabaseAvatarStorage.initialize() chấp nhận bucket tương thích và tự tạo bucket khi chưa tồn tại', async () => {
    // 1. Bucket có giới hạn đúng 2 MiB và đủ 3 định dạng JPEG, PNG, WEBP
    const exactCompatibleFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: true,
        file_size_limit: 2 * 1024 * 1024,
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', exactCompatibleFetch).initialize())
      .resolves.toBeUndefined();

    // 2. Bucket không đặt giới hạn (null/unset) hoặc dùng wildcard image/*
    const unsetCompatibleFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: true,
        file_size_limit: null,
        allowed_mime_types: null,
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', unsetCompatibleFetch).initialize())
      .resolves.toBeUndefined();

    const wildcardCompatibleFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: true,
        file_size_limit: 5 * 1024 * 1024,
        allowed_mime_types: ['image/*'],
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', wildcardCompatibleFetch).initialize())
      .resolves.toBeUndefined();

    // 3. Bucket chưa tồn tại -> tự tạo public bucket với 2 MiB và 3 MIME bắt buộc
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
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', autoCreateFetch).initialize())
      .resolves.toBeUndefined();
    expect(createCalls).toHaveLength(2);
    expect(createCalls[1].method).toBe('POST');
    expect(JSON.parse(createCalls[1].body!)).toMatchObject({
      id: 'avatars',
      name: 'avatars',
      public: true,
      file_size_limit: 2 * 1024 * 1024,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
    });

    // 4. Xung đột 409 khi tạo bucket -> đọc lại bucket tương thích vẫn hợp lệ
    let conflictGetCount = 0;
    const conflictCompatibleFetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        conflictGetCount++;
        if (conflictGetCount === 1) {
          return new Response(JSON.stringify({ error: 'Bucket not found' }), { status: 404 });
        }
        return new Response(JSON.stringify({
          id: 'avatars',
          public: true,
          file_size_limit: 2 * 1024 * 1024,
          allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Already exists' }), { status: 409 });
    }) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', conflictCompatibleFetch).initialize())
      .resolves.toBeUndefined();

    expect(() => new SupabaseAvatarStorage('http://insecure.supabase.co', SERVICE_KEY, 'avatars'))
      .toThrow('Invalid Supabase avatar storage configuration');
  });

  it('SupabaseAvatarStorage.initialize() từ chối bucket private, giới hạn dung lượng quá thấp hoặc thiếu định dạng bắt buộc (kể cả sau xung đột 409)', async () => {
    // 1. Bucket private
    const privateFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: false,
        file_size_limit: 2 * 1024 * 1024,
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', privateFetch).initialize())
      .rejects.toThrow(/public must be true/);

    // 2. Bucket có file_size_limit quá thấp (1 KB < 2 MiB)
    const tooSmallFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: true,
        file_size_limit: 1024,
        allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', tooSmallFetch).initialize())
      .rejects.toThrow(/file_size_limit \(1024\).*2097152/);

    // 3. Bucket thiếu một định dạng bắt buộc (thiếu image/webp)
    const missingMimeFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        id: 'avatars',
        public: true,
        file_size_limit: 2 * 1024 * 1024,
        allowed_mime_types: ['image/jpeg', 'image/png'],
      }), { status: 200 }),
    ) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', missingMimeFetch).initialize())
      .rejects.toThrow(/allowed_mime_types.*image\/webp/);

    // 4. Sau xung đột tạo bucket (409), đọc lại bucket thấy cấu hình không đạt -> phải báo rõ lỗi cần chỉnh
    let getCount = 0;
    const conflictIncompatibleFetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        getCount++;
        if (getCount === 1) {
          return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
        }
        return new Response(JSON.stringify({
          id: 'avatars',
          public: true,
          file_size_limit: 1024,
          allowed_mime_types: ['image/png'],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Conflict' }), { status: 409 });
    }) as unknown as typeof fetch;
    await expect(new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', conflictIncompatibleFetch).initialize())
      .rejects.toThrow(/file_size_limit \(1024\).*allowed_mime_types.*image\/jpeg, image\/webp/);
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

  it('Lưu tác vụ dọn ảnh cùng transaction và thử lại thành công sau khi Supabase phục hồi & API khởi động lại (thay avatar & xóa avatar)', async () => {
    const fake = createFakeSupabaseFetcher();
    const avatarStorage = new SupabaseAvatarStorage(SUPABASE_URL, SERVICE_KEY, 'avatars', fake.fetcher);
    const repo = new MemoryRepository();
    const user = fixtureUser(await passwords.hash('OldPass@123'));
    user.email = 'retry-cleanup@example.com';
    user.fullName = 'Retry User';
    repo.users.set(user.id, user);

    let current = new Date('2026-11-26T00:00:00Z');
    const now = () => current;
    const appConfig = config();

    const app1 = await buildApp({
      config: appConfig,
      repo,
      passwords,
      avatarStorage,
      now,
    });
    apps.push(app1);

    const loginRes = await app1.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email: user.email, password: 'OldPass@123' },
    });
    const headers = { authorization: `Bearer ${loginRes.json().data.accessToken as string}` };

    // Bước 1: Upload avatar A thành công
    const jpgForm = buildMultipartPayload('avatar-a.jpg', 'image/jpeg', SAMPLE_JPEG);
    const uploadA = await app1.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': jpgForm.contentType },
      payload: jpgForm.body,
    });
    expect(uploadA.statusCode).toBe(200);
    const avatarAUrl = uploadA.json().data.avatarUrl as string;
    const avatarAKey = avatarStorage.extractManagedKey(avatarAUrl)!;
    expect(fake.objects.has(avatarAKey)).toBe(true);

    // Bước 2: Giả lập Supabase lỗi DELETE lần đầu khi user thay sang avatar B
    fake.setDeleteFailures(1);
    const pngForm = buildMultipartPayload('avatar-b.png', 'image/png', SAMPLE_PNG);
    const uploadB = await app1.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...headers, 'content-type': pngForm.contentType },
      payload: pngForm.body,
    });
    expect(uploadB.statusCode).toBe(200);
    const avatarBUrl = uploadB.json().data.avatarUrl as string;
    const avatarBKey = avatarStorage.extractManagedKey(avatarBUrl)!;

    // Avatar mới B vẫn hiển thị qua GET /api/users/me; file cũ A vẫn còn trên storage và có job chờ retry trong DB
    const meBeforeRetry = await app1.inject({ method: 'GET', url: '/api/users/me', headers });
    expect(meBeforeRetry.statusCode).toBe(200);
    expect(meBeforeRetry.json().data.avatarUrl).toBe(avatarBUrl);
    expect(fake.objects.has(avatarAKey)).toBe(true);
    expect(fake.objects.has(avatarBKey)).toBe(true);
    const pendingJobA = repo.avatarCleanupJobs.get(avatarAUrl);
    expect(pendingJobA?.deletedAt).toBeNull();
    expect(pendingJobA?.deleteAfter.getTime()).toBe(current.getTime() + 60_000);

    // Bước 3: Mô phỏng API khởi động lại (đóng app1, tạo app2 mới dùng chung repo) + thời gian qua 1 phút khi Supabase đã phục hồi
    await app1.close();
    apps.pop();
    current = new Date(current.getTime() + 61_000);

    const app2 = await buildApp({
      config: appConfig,
      repo,
      passwords,
      avatarStorage,
      now,
    });
    attachAvatarCleanup(app2, { repo, avatarStorage, now, intervalMs: 60_000 });
    apps.push(app2);
    // Chạy thử lại cleanup sau khi khởi động lại (giống onListen)
    const retryReplaceResult = await repo.cleanupAvatars(url => avatarStorage.deleteByUrl(url), now(), 25);
    expect(retryReplaceResult).toEqual({ deleted: 1, failed: 0 });
    expect(fake.objects.has(avatarAKey)).toBe(false);
    expect(fake.objects.has(avatarBKey)).toBe(true);
    expect(repo.avatarCleanupJobs.get(avatarAUrl)?.deletedAt).not.toBeNull();

    // Avatar mới B vẫn hiển thị bình thường sau khi dọn xong file cũ A
    const meAfterRetry = await app2.inject({ method: 'GET', url: '/api/users/me', headers });
    expect(meAfterRetry.statusCode).toBe(200);
    expect(meAfterRetry.json().data.avatarUrl).toBe(avatarBUrl);

    // Bước 4: DELETE /api/users/me/avatar khi Supabase lỗi DELETE lần đầu -> vẫn trả 200, avatarUrl = null, job dọn B được lưu
    fake.setDeleteFailures(1);
    const deleteRes = await app2.inject({
      method: 'DELETE',
      url: '/api/users/me/avatar',
      headers,
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().data.avatarUrl).toBeNull();
    expect(fake.objects.has(avatarBKey)).toBe(true);
    expect(repo.avatarCleanupJobs.get(avatarBUrl)?.deletedAt).toBeNull();

    // Sau khi Supabase phục hồi & qua thời gian backoff -> thử lại xóa đúng file B
    current = new Date(current.getTime() + 61_000);
    const retryDeleteResult = await repo.cleanupAvatars(url => avatarStorage.deleteByUrl(url), now(), 25);
    expect(retryDeleteResult).toEqual({ deleted: 1, failed: 0 });
    expect(fake.objects.has(avatarBKey)).toBe(false);
    expect(repo.avatarCleanupJobs.get(avatarBUrl)?.deletedAt).not.toBeNull();
  });

  it('PostgreSQL Repository.cleanupAvatars dùng SKIP LOCKED, lùi lịch khi lỗi và xóa đúng khi thành công', async () => {
    const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    let callIdx = 0;
    const targetUrl = `${SUPABASE_URL}/storage/v1/object/public/avatars/users/u1/00000000-0000-4000-8000-000000000001.jpg`;
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes('FROM avatar_cleanup_jobs')) {
          callIdx++;
          return callIdx === 1 ? { rows: [{ avatar_url: targetUrl }] } : { rows: [] };
        }
        if (sql.includes('FROM users WHERE avatar_url')) {
          return { rows: [] };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;
    const pool = { connect: vi.fn(async () => client) } as unknown as Pool;
    const pgRepo = createRepository(pool);
    const now = new Date('2026-11-26T00:00:00Z');

    // Lần 1: remove thất bại -> lùi delete_after + 1 phút
    const first = await pgRepo.cleanupAvatars!(async () => { throw new Error('Supabase down'); }, now, 5);
    expect(first).toEqual({ deleted: 0, failed: 1 });
    expect(queries.some(q => q.sql.includes('FOR UPDATE SKIP LOCKED'))).toBe(true);
    expect(queries.some(q => q.sql.includes('UPDATE avatar_cleanup_jobs SET delete_after'))).toBe(true);

    // Lần 2: remove thành công -> đánh dấu deleted_at
    callIdx = 0;
    queries.length = 0;
    const second = await pgRepo.cleanupAvatars!(async () => {}, now, 5);
    expect(second).toEqual({ deleted: 1, failed: 0 });
    expect(queries.some(q => q.sql.includes('UPDATE avatar_cleanup_jobs SET deleted_at'))).toBe(true);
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
