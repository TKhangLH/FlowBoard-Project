import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import { createCardAssigneePostgresRepository } from '../src/cards/card.assignees.repository.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

let passwords: Awaited<ReturnType<typeof createPasswords>>;
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  passwords = await createPasswords(config().argon2);
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

const SAMPLE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
const SAMPLE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00]);
const SAMPLE_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP'),
  Buffer.from('VP8 '),
]);
const SAMPLE_PDF = Buffer.from('%PDF-1.4\n%fake-pdf-content');

function buildMultipartPayload(filename: string, contentType: string, content: Buffer) {
  const boundary = '----FlowBoardTestBoundary12345';
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat([header, content, footer]),
  };
}

async function setupProfileFixture() {
  const settings = config();
  const repo = new MemoryRepository();
  const user = fixtureUser(await passwords.hash('OldPass@123'));
  user.email = 'nguyenvana@example.com';
  user.fullName = 'Nguyễn Văn A';
  repo.users.set(user.id, user);

  const app = await buildApp({
    config: settings,
    repo,
    passwords,
    now: () => new Date('2026-11-19T00:00:00Z'),
  });
  apps.push(app);

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: origin,
    payload: { email: user.email, password: 'OldPass@123' },
  });
  const token = loginRes.json().data.accessToken as string;

  return {
    app,
    repo,
    user,
    headers: { authorization: `Bearer ${token}` },
  };
}

describe('[PBI-043] Quản lý Hồ sơ cá nhân (BDD)', () => {
  it('Scenario 1: Xem thông tin hồ sơ cá nhân qua GET /api/users/me (chặn 401 khi chưa đăng nhập)', async () => {
    const f = await setupProfileFixture();

    const unauth = await f.app.inject({ method: 'GET', url: '/api/users/me' });
    expect(unauth.statusCode).toBe(401);

    const res = await f.app.inject({
      method: 'GET',
      url: '/api/users/me',
      headers: f.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({
      id: f.user.id,
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
    });
  });

  it('Scenario 2 & 5: Cập nhật tên hiển thị thành công và từ chối khi tên trống', async () => {
    const f = await setupProfileFixture();

    const emptyRes = await f.app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: f.headers,
      payload: { fullName: '   ' },
    });
    expect(emptyRes.statusCode).toBe(400);
    expect(emptyRes.json().error.message).toBe('Tên hiển thị không được để trống');
    expect(f.repo.users.get(f.user.id)?.fullName).toBe('Nguyễn Văn A');

    const okRes = await f.app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: f.headers,
      payload: { fullName: '  John Doe  ' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().data.fullName).toBe('John Doe');
    expect(okRes.json().data.name).toBe('John Doe');
    expect(f.repo.users.get(f.user.id)?.fullName).toBe('John Doe');
  });

  it('Scenario 3, 6 & 7: Đổi mật khẩu thành công (đăng nhập lại bằng mật khẩu mới) và chặn sai mật khẩu cũ / không khớp', async () => {
    const f = await setupProfileFixture();

    const wrongOld = await f.app.inject({
      method: 'PATCH',
      url: '/api/users/me/password',
      headers: f.headers,
      payload: {
        oldPassword: 'WrongOldPass',
        newPassword: 'NewPass@456',
        confirmPassword: 'NewPass@456',
      },
    });
    expect(wrongOld.statusCode).toBe(400);
    expect(wrongOld.json().error.message).toBe('Mật khẩu cũ không đúng');

    const mismatch = await f.app.inject({
      method: 'PATCH',
      url: '/api/users/me/password',
      headers: f.headers,
      payload: {
        oldPassword: 'OldPass@123',
        newPassword: 'NewPass@456',
        confirmPassword: 'MismatchPass@789',
      },
    });
    expect(mismatch.statusCode).toBe(400);
    expect(mismatch.json().error.message).toBe('Mật khẩu mới và xác nhận mật khẩu không khớp');

    const okRes = await f.app.inject({
      method: 'PATCH',
      url: '/api/users/me/password',
      headers: f.headers,
      payload: {
        oldPassword: 'OldPass@123',
        newPassword: 'NewPass@456',
        confirmPassword: 'NewPass@456',
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(typeof okRes.json().data.accessToken).toBe('string');

    // Đăng nhập lại bằng mật khẩu mới thành công, mật khẩu cũ bị từ chối
    const oldLogin = await f.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email: f.user.email, password: 'OldPass@123' },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await f.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: origin,
      payload: { email: f.user.email, password: 'NewPass@456' },
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('Scenario 4: Tải ảnh đại diện thành công cho JPG, PNG, WEBP (< 2MB) qua multipart và JSON', async () => {
    const f = await setupProfileFixture();

    const multipartJpg = buildMultipartPayload('avatar.jpg', 'image/jpeg', SAMPLE_JPEG);
    const jpgRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...f.headers, 'content-type': multipartJpg.contentType },
      payload: multipartJpg.body,
    });
    expect(jpgRes.statusCode).toBe(200);
    expect(jpgRes.json().data.avatarUrl).toMatch(/^data:image\/jpeg;base64,/);

    const multipartPng = buildMultipartPayload('avatar.png', 'image/png', SAMPLE_PNG);
    const pngRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...f.headers, 'content-type': multipartPng.contentType },
      payload: multipartPng.body,
    });
    expect(pngRes.statusCode).toBe(200);
    expect(pngRes.json().data.avatarUrl).toMatch(/^data:image\/png;base64,/);

    const webpRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: f.headers,
      payload: { dataUrl: `data:image/webp;base64,${SAMPLE_WEBP.toString('base64')}` },
    });
    expect(webpRes.statusCode).toBe(200);
    expect(webpRes.json().data.avatarUrl).toMatch(/^data:image\/webp;base64,/);
  });

  it('Scenario 8 & 9: Từ chối ảnh quá 2MB và file sai định dạng (kể cả file giả đuôi .jpg)', async () => {
    const f = await setupProfileFixture();

    // > 2MB JPEG
    const tooLargeJpg = Buffer.concat([SAMPLE_JPEG, Buffer.alloc(2 * 1024 * 1024 + 10)]);
    const largeMultipart = buildMultipartPayload('large_avatar.jpg', 'image/jpeg', tooLargeJpg);
    const largeRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...f.headers, 'content-type': largeMultipart.contentType },
      payload: largeMultipart.body,
    });
    expect(largeRes.statusCode).toBe(400);
    expect(largeRes.json().error.message).toBe('Kích thước ảnh không được vượt quá 2MB');

    // PDF file
    const pdfMultipart = buildMultipartPayload('document.pdf', 'application/pdf', SAMPLE_PDF);
    const pdfRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...f.headers, 'content-type': pdfMultipart.contentType },
      payload: pdfMultipart.body,
    });
    expect(pdfRes.statusCode).toBe(400);
    expect(pdfRes.json().error.message).toBe('Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP.');

    // PDF đổi đuôi giả thành avatar.jpg + header image/jpeg -> vẫn bị chặn bởi kiểm tra magic bytes
    const spoofedMultipart = buildMultipartPayload('avatar.jpg', 'image/jpeg', SAMPLE_PDF);
    const spoofedRes = await f.app.inject({
      method: 'POST',
      url: '/api/users/me/avatar',
      headers: { ...f.headers, 'content-type': spoofedMultipart.contentType },
      payload: spoofedMultipart.body,
    });
    expect(spoofedRes.statusCode).toBe(400);
    expect(spoofedRes.json().error.message).toBe('Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP.');
  });

  it('Scenario 10: Tên hiển thị và avatar mới đồng bộ trong danh sách thành viên Board & Assignee', async () => {
    const boardId = randomUUID();
    const userId = randomUUID();
    const avatarDataUrl = `data:image/png;base64,${SAMPLE_PNG.toString('base64')}`;

    const repo = createCardAssigneePostgresRepository({
      async query(sql: string) {
        const s = String(sql);
        if (s.includes('FROM boards')) return { rows: [{ id: boardId }] };
        if (s.includes('SELECT role FROM board_members')) return { rows: [{ role: 'Member' }] };
        if (s.includes('JOIN users u')) {
          return {
            rows: [
              {
                id: userId,
                fullName: 'John Doe',
                email: 'nguyenvana@example.com',
                avatarUrl: avatarDataUrl,
                role: 'Member',
              },
            ],
          };
        }
        return { rows: [] };
      },
      connect: async () => {
        throw new Error('not used');
      },
    } as unknown as Pick<Pool, 'connect' | 'query'>);

    const members = await repo.getAssignableMembers(boardId, userId);
    expect(members[0]).toMatchObject({
      id: userId,
      fullName: 'John Doe',
      avatarUrl: avatarDataUrl,
    });
  });
});
