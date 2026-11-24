import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { it, expect } from 'vitest';
import { buildApp } from '../src/app.js';
import { LocalStorageProvider, readStorageConfig } from '../src/attachments/storage.js';
import { config, MemoryRepository } from './helpers.js';

it('local signed HTTP serves original binary with safe headers and rejects invalid/expired capabilities', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flowboard-attachment-http-'));
  let now = Date.now();
  const storage = new LocalStorageProvider(root, 'http://localhost:3001', () => now);
  const app = await buildApp({ config: config(), repo: new MemoryRepository(), localAttachmentStorage: storage,
    passwords: { hash: async () => 'synthetic', verify: async () => false } });
  try {
    const key = `cards/${randomUUID()}/${randomUUID()}`, bytes = Buffer.from('89504e470d0a1a0a00ff', 'hex');
    await storage.put({ key, bytes, contentType: 'image/png' });
    const url = await storage.getSignedUrl(key, 300, { filename: 'thiết kế.png', mimeType: 'image/png', download: true });
    const path = new URL(url).pathname;
    const response = await app.inject({ method: 'GET', url: path });
    expect(response.statusCode).toBe(200); expect(response.rawPayload).toEqual(bytes);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.headers['content-disposition']).toContain("filename*=UTF-8''thi%E1%BA%BFt%20k%E1%BA%BF.png");
    expect(response.headers['cache-control']).toContain('no-store');
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const http = await fetch(address + path);
    expect(http.status).toBe(200); expect(Buffer.from(await http.arrayBuffer())).toEqual(bytes);
    expect((await app.inject({ method: 'GET', url: path + 'tampered' })).statusCode).toBe(404);
    now += 300001;
    expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(404);
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});
it('local defaults follow the API port convention', () => {
  expect(readStorageConfig({ NODE_ENV: 'test' }).baseUrl).toBe('http://localhost:3001');
  expect(readStorageConfig({ NODE_ENV: 'test', PORT: '4321' }).baseUrl).toBe('http://localhost:4321');
});
