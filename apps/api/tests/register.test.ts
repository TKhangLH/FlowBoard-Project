import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

let passwords: Awaited<ReturnType<typeof createPasswords>>;
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  passwords = await createPasswords(config().argon2);
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function setup() {
  const settings = config();
  const repo = new MemoryRepository();
  const app = await buildApp({ config: settings, repo, passwords, now: () => new Date('2026-11-13T00:00:00Z') });
  apps.push(app);
  app.get('/fixture-protected', { preHandler: app.authenticate }, async request => ({ userId: request.userId }));
  return { app, repo };
}

describe('[PBI-038] POST /api/auth/register', () => {
  it('Scenario 1: đăng ký tài khoản thành công với Email, Mật khẩu (hash Argon2id) và tự động đăng nhập', async () => {
    const { app, repo } = await setup();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'Nguyễn Văn A',
        email: '  NguyenVanA@Example.com ',
        password: 'Matkhau@123',
        confirmPassword: 'Matkhau@123',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data.user).toMatchObject({
      email: 'nguyenvana@example.com',
      name: 'Nguyễn Văn A',
      isEmailVerified: false,
    });
    expect(typeof body.data.accessToken).toBe('string');

    const cookie = res.cookies.find(c => c.name === 'refresh_token');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);

    // Mật khẩu được lưu dưới dạng hash Argon2id, không lưu plaintext
    const created = [...repo.users.values()].find(u => u.email === 'nguyenvana@example.com');
    expect(created).toBeDefined();
    expect(created!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(created!.passwordHash).not.toContain('Matkhau@123');

    // Token trả về dùng được ngay cho endpoint bảo vệ
    const meRes = await app.inject({
      method: 'GET',
      url: '/fixture-protected',
      headers: { authorization: `Bearer ${body.data.accessToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().userId).toBe(created!.id);
  });

  it('Scenario 3: thất bại 409 khi Email đã tồn tại (không phân biệt hoa/thường)', async () => {
    const { app, repo } = await setup();
    const existing = fixtureUser(await passwords.hash('ExistingPass@1'));
    existing.email = 'existing@example.com';
    repo.users.set(existing.id, existing);

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'Nguyễn Văn B',
        email: 'EXISTING@example.com',
        password: 'NewPassword@456',
        confirmPassword: 'NewPassword@456',
      },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toBe('Email này đã được sử dụng. Bạn có muốn đăng nhập không?');
    expect(repo.users.size).toBe(1);
  });

  it('Scenario 4: thất bại 400 với Email không hợp lệ', async () => {
    const { app, repo } = await setup();

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'Nguyễn Văn C',
        email: 'invalid-email',
        password: 'ValidPass@789',
        confirmPassword: 'ValidPass@789',
      },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Vui lòng nhập email hợp lệ.');
    expect(repo.users.size).toBe(0);
  });

  it('Scenario 5: thất bại 400 với Mật khẩu yếu (thiếu độ dài hoặc ký tự bắt buộc)', async () => {
    const { app, repo } = await setup();

    for (const weakPassword of ['123', 'abcdefgh', 'Abcdefgh', 'Abcdefg1']) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        headers: origin,
        payload: {
          fullName: 'Nguyễn Văn D',
          email: 'nguyenvand@example.com',
          password: weakPassword,
          confirmPassword: weakPassword,
        },
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().error.message).toBe(
        'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
      );
    }
    expect(repo.users.size).toBe(0);
  });

  it('từ chối khi xác nhận mật khẩu không khớp hoặc thiếu tên đầy đủ', async () => {
    const { app } = await setup();

    const mismatchRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'Nguyễn Văn E',
        email: 'nguyenvane@example.com',
        password: 'ValidPass@789',
        confirmPassword: 'OtherPass@789',
      },
    });
    expect(mismatchRes.statusCode).toBe(400);
    expect(mismatchRes.json().error.message).toBe('Mật khẩu xác nhận không khớp.');

    const missingNameRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: '   ',
        email: 'nguyenvane@example.com',
        password: 'ValidPass@789',
      },
    });
    expect(missingNameRes.statusCode).toBe(400);
    expect(missingNameRes.json().error.message).toBe('Vui lòng nhập tên đầy đủ.');
  });

  it('chặn origin không hợp lệ (403) và non-JSON payload (415)', async () => {
    const { app } = await setup();

    const badOriginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { origin: 'https://evil.example.com' },
      payload: { fullName: 'A', email: 'a@example.com', password: 'ValidPass@789' },
    });
    expect(badOriginRes.statusCode).toBe(403);

    const nonJsonRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { ...origin, 'content-type': 'text/plain' },
      payload: 'plain text',
    });
    expect(nonJsonRes.statusCode).toBe(415);
  });
});
