import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createPasswords } from '../../src/password.js';
import { config, fixtureUser, MemoryRepository, origin } from '../helpers.js';
import { createMemoryBoardViewConfigRepository } from '../../src/boards/view-configs.repository.js';
import type { BoardViewConfigRepository } from '../../src/boards/view-configs.contracts.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  vi.restoreAllMocks();
});

async function setupApp(initialRepo?: BoardViewConfigRepository) {
  const settings = config();
  const passwords = await createPasswords(settings.argon2);
  const password = randomBytes(18).toString('hex');
  const user = fixtureUser(await passwords.hash(password));
  const repo = new MemoryRepository();
  repo.users.set(user.id, user);

  const boardViewConfigRepo = initialRepo ?? createMemoryBoardViewConfigRepository();

  app = await buildApp({
    config: settings,
    repo,
    passwords,
    boardViewConfigRepo,
  });
  await app.ready();

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: origin,
    payload: { email: user.email, password },
  });
  const token = loginRes.json().data.accessToken;

  const authHeader = {
    authorization: `Bearer ${token}`,
    ...origin,
  };

  return { app, user, token, authHeader, boardViewConfigRepo };
}

describe('Board View Configs API Routes (PBI-032 Cross-Device Persistence)', () => {
  const boardId = randomUUID();

  it('Yêu cầu xác thực Bearer token (401 khi chưa đăng nhập)', async () => {
    const { app } = await setupApp();

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}/view-configs`,
      headers: origin,
    });
    expect(getRes.statusCode).toBe(401);

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/view-configs/table`,
      headers: origin,
      payload: { settings: { hiddenColumns: ['dueDate'] } },
    });
    expect(putRes.statusCode).toBe(401);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${boardId}/view-configs/table`,
      headers: origin,
    });
    expect(delRes.statusCode).toBe(401);
  });

  it('GET /api/boards/:boardId/view-configs trả về danh sách rỗng ban đầu', async () => {
    const { app, authHeader } = await setupApp();

    const res = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}/view-configs`,
      headers: authHeader,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ data: [] });
  });

  it('PUT lưu và cập nhật cấu hình cho từng View kèm isLastActive', async () => {
    const { app, authHeader } = await setupApp();

    // 1. Lưu cấu hình Table view và đánh dấu là active
    const putTable = await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/view-configs/table`,
      headers: authHeader,
      payload: {
        settings: { hiddenColumns: ['assignees', 'dueDate'], sortBy: 'dueDate', sortDirection: 'asc' },
        isLastActive: true,
      },
    });

    expect(putTable.statusCode).toBe(200);
    const tableData = putTable.json().data;
    expect(tableData.viewTypeId).toBe('table');
    expect(tableData.isLastActive).toBe(true);
    expect(tableData.settings.hiddenColumns).toEqual(['assignees', 'dueDate']);

    // 2. Lưu tiếp cấu hình List view và chuyển isLastActive sang List
    const putList = await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/view-configs/list`,
      headers: authHeader,
      payload: {
        settings: { groupBy: 'list', sortBy: 'priority' },
        isLastActive: true,
      },
    });

    expect(putList.statusCode).toBe(200);
    const listData = putList.json().data;
    expect(listData.viewTypeId).toBe('list');
    expect(listData.isLastActive).toBe(true);

    // 3. GET lại: Table view phải tự động có isLastActive = false, List view là true
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}/view-configs`,
      headers: authHeader,
    });

    expect(getRes.statusCode).toBe(200);
    const configs = getRes.json().data;
    expect(configs).toHaveLength(2);

    const tableConfig = configs.find((c: any) => c.viewTypeId === 'table');
    const listConfig = configs.find((c: any) => c.viewTypeId === 'list');

    expect(tableConfig.isLastActive).toBe(false);
    expect(tableConfig.settings.hiddenColumns).toEqual(['assignees', 'dueDate']);
    expect(listConfig.isLastActive).toBe(true);
    expect(listConfig.settings.groupBy).toBe('list');
  });

  it('Từ chối loại view không hợp lệ với mã lỗi 400', async () => {
    const { app, authHeader } = await setupApp();

    const res = await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/view-configs/unknown_view_type`,
      headers: authHeader,
      payload: { settings: {} },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('DELETE xóa cấu hình của một view cụ thể thành công', async () => {
    const { app, authHeader } = await setupApp();

    // Tạo config table
    await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/view-configs/table`,
      headers: authHeader,
      payload: { settings: { hiddenColumns: ['assignees'] } },
    });

    // Delete
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/boards/${boardId}/view-configs/table`,
      headers: authHeader,
    });

    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data.success).toBe(true);

    // GET lại phải rỗng
    const getRes = await app.inject({
      method: 'GET',
      url: `/api/boards/${boardId}/view-configs`,
      headers: authHeader,
    });
    expect(getRes.json().data).toHaveLength(0);
  });
});
