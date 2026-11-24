import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { validateFile, MAX_BYTES } from '../src/attachments/validation.js';
import { LocalStorageProvider, SupabaseStorageProvider, readStorageConfig } from '../src/attachments/storage.js';

const png = Buffer.from('89504e470d0a1a0a', 'hex');
describe('PBI-046 file validation', () => {
  it.each([
    ['thiết kế.png', 'image/png', png],
    ['design_spec.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n%%EOF')],
    ['banner_image.jpg', 'image/jpeg', Buffer.from('ffd8ffe0', 'hex')],
  ])('accepts %s with verified signature', (filename, mimeType, bytes) => {
    expect(validateFile({ filename, mimeType, bytes })).toBe(mimeType);
  });
  it('accepts exactly 10 MiB, rejects larger and empty files', () => {
    const bytes = Buffer.alloc(MAX_BYTES); png.copy(bytes);
    expect(validateFile({ filename: 'a.png', mimeType: 'image/png', bytes })).toBe('image/png');
    expect(() => validateFile({ filename: 'a.png', mimeType: 'image/png', bytes: Buffer.alloc(MAX_BYTES + 1) })).toThrow('Kích thước file không được vượt quá 10MB');
    expect(() => validateFile({ filename: 'a.png', mimeType: 'image/png', bytes: Buffer.alloc(0) })).toThrow();
  });
  it.each(['a.exe', 'a.bat', '../a.png', 'a\\b.png', '<img>.png', 'a\u0000.png', 'a'.repeat(256) + '.png'])('rejects unsafe filename %s', filename => {
    expect(() => validateFile({ filename, mimeType: 'image/png', bytes: png })).toThrow();
  });
  it('rejects forged signatures, MIME mismatches and extensions', () => {
    for (const input of [
      { filename: 'a.png', mimeType: 'image/png', bytes: Buffer.from('MZ executable') },
      { filename: 'a.pdf', mimeType: 'application/pdf', bytes: png },
      { filename: 'a.jpg', mimeType: 'image/png', bytes: png },
    ]) expect(() => validateFile(input)).toThrow('Định dạng file không hợp lệ');
  });
});

describe('PBI-046 private storage', () => {
  it('rejects non-origin local URLs, credentials and local storage outside development/test', () => {
    for (const baseUrl of ['https://synthetic:synthetic@files.example.invalid', 'https://files.example.invalid/path',
      'https://files.example.invalid?query=synthetic', 'https://files.example.invalid/#fragment', 'invalid-url']) {
      expect(() => readStorageConfig({ NODE_ENV: 'test', ATTACHMENT_BASE_URL: baseUrl })).toThrow('Invalid attachment base URL');
    }
    expect(() => readStorageConfig({ NODE_ENV: 'staging', ATTACHMENT_STORAGE: 'local' })).toThrow();
  });
  it('rejects signature aliases and invalid signed URL TTLs', async () => {
    const root = await mkdtemp(join(tmpdir(), 'flowboard-storage-test-'));
    try {
      const storage = new LocalStorageProvider(root, 'http://localhost:3001');
      const key = `cards/${randomUUID()}/${randomUUID()}`;
      const options = { filename: 'a.png', mimeType: 'image/png', download: false };
      await storage.put({ key, bytes: png, contentType: 'image/png' });
      const url = await storage.getSignedUrl(key, 300, options);
      const token = new URL(url).pathname.split('/').pop()!;
      await expect(storage.readSigned(token + '!')).rejects.toThrow();
      for (const ttl of [0, -1, 301, 1.5, NaN]) await expect(storage.getSignedUrl(key, ttl, options)).rejects.toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('Supabase sanitizes non-JSON upstream errors and sends idempotent remove requests', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const storage = new SupabaseStorageProvider('https://storage.example.invalid', 'synthetic-test-only', 'private', fetcher);
    fetcher.mockResolvedValueOnce(new Response('sensitive-upstream-body', { status: 200 }));
    await expect(storage.initialize()).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE', message: expect.not.stringContaining('sensitive') });
    const key = `cards/${randomUUID()}/${randomUUID()}`;
    fetcher.mockResolvedValueOnce(new Response('sensitive-upstream-body', { status: 200 }));
    await expect(storage.getSignedUrl(key, 300, { filename: 'a.png', mimeType: 'image/png', download: false }))
      .rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE', message: expect.not.stringContaining('sensitive') });
    for (let i = 0; i < 2; i++) {
      fetcher.mockResolvedValueOnce(new Response('[]', { status: 200 })); await storage.delete(key);
    }
    expect(fetcher.mock.calls[3][1]).toMatchObject({ method: 'DELETE', body: JSON.stringify({ prefixes: [key] }), redirect: 'error' });
    fetcher.mockRejectedValueOnce(new Error('sensitive-network-error'));
    await expect(storage.delete(key)).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE', message: expect.not.stringContaining('sensitive') });
  });
  it('local put/read signed capability, tampering, expiry, traversal and idempotent delete', async () => {
    const root = await mkdtemp(join(tmpdir(), 'flowboard-storage-test-'));
    try {
      let now = 1000;
      const storage = new LocalStorageProvider(root, 'http://localhost:3000', () => now);
      const key = `cards/${randomUUID()}/${randomUUID()}`;
      await storage.put({ key, bytes: png, contentType: 'image/png' });
      const url = await storage.getSignedUrl(key, 300, { filename: 'thiết kế.png', mimeType: 'image/png', download: true });
      const token = new URL(url).pathname.split('/').pop()!;
      expect((await storage.readSigned(token)).bytes).toEqual(png);
      await expect(storage.readSigned(token + 'x')).rejects.toThrow();
      now += 300001;
      await expect(storage.readSigned(token)).rejects.toThrow();
      await expect(storage.put({ key: '../escape', bytes: png, contentType: 'image/png' })).rejects.toThrow();
      await storage.delete(key); await storage.delete(key);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('Supabase requires a private bucket and uses short signed URLs', async () => {
    const fetcher = vi.fn<typeof fetch>();
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ public: false }), { status: 200 }));
    fetcher.mockResolvedValueOnce(new Response('', { status: 200 }));
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ signedURL: '/object/sign/private/file?token=synthetic' }), { status: 200 }));
    const storage = new SupabaseStorageProvider('https://storage.example.invalid', 'synthetic-test-only', 'private', fetcher);
    await storage.initialize();
    const key = `cards/${randomUUID()}/${randomUUID()}`;
    await storage.put({ key, bytes: png, contentType: 'image/png' });
    expect(await storage.getSignedUrl(key, 300, { filename: 'a.png', mimeType: 'image/png', download: false })).toContain('/storage/v1/object/sign/');
    expect(fetcher.mock.calls[2][1]?.body).toBe(JSON.stringify({ expiresIn: 300 }));
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ public: true }), { status: 200 }));
    await expect(storage.initialize()).rejects.toThrow();
  });
  it('fails closed in production without durable Supabase configuration', () => {
    expect(() => readStorageConfig({ NODE_ENV: 'production' })).toThrow();
    expect(() => readStorageConfig({ NODE_ENV: 'production', ATTACHMENT_STORAGE: 'local' })).toThrow();
  });
});
