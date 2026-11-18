import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole } from '../src/authorization/contracts.js';
import { createFractionalCardKeyAllocator } from '../src/cards/card.allocator.js';
import type { CardRecord } from '../src/cards/card.contracts.js';
import { cardRoutes } from '../src/cards/card.routes.js';
import { createCardService, type CardRepository, type CardTransaction } from '../src/cards/card.service.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

async function fixture(role: BoardRole | null = 'Member') {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-10-30T00:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  const boardId = randomUUID();
  const listId = randomUUID();
  const cardId = randomUUID();
  const list = { id: listId, boardId };
  const card = { id: cardId, listId };

  let currentTitle = 'Thiết kế giao diện Đăng nhập';
  let currentDescription: string | null = null;

  const tx: CardTransaction<string> = {
    roles: {
      findRole: vi.fn(async selector => {
        if (role === null) return null;
        return { ...selector, role };
      }),
    },
    resources: {
      findList: vi.fn(async id => (id === listId ? list : null)),
      findCard: vi.fn(async id => (id === cardId ? card : null)),
    },
    lockBoard: vi.fn(async id => id === boardId),
    getCardStats: vi.fn(async () => ({ count: 1, lastKey: 'a0' })),
    insertCard: vi.fn(async (data: { boardId: string; listId: string; title: string; position: string }): Promise<CardRecord<string>> => ({
      id: randomUUID(),
      listId: data.listId,
      title: data.title,
      position: data.position,
      createdAt: now(),
      updatedAt: now(),
    })),
    updateTitle: vi.fn(async (id: string, title: string): Promise<CardRecord<string>> => {
      currentTitle = title;
      return {
        id,
        listId,
        title,
        position: 'a0',
        createdAt: now(),
        updatedAt: new Date('2026-10-30T01:00:00Z'),
      };
    }),
    updateDescription: vi.fn(async (id: string, description: string): Promise<CardRecord<string>> => {
      currentDescription = description;
      return {
        id,
        listId,
        title: currentTitle,
        description,
        position: 'a0',
        createdAt: now(),
        updatedAt: new Date('2026-10-30T01:00:00Z'),
      };
    }),
  };

  const repository: CardRepository<string> = {
    transaction: async work => work(tx),
  };
  const allocator = createFractionalCardKeyAllocator();
  const service = createCardService(repository, allocator);

  app.register(cardRoutes, { service });
  await app.ready();

  const url = `/api/cards/${cardId}`;
  const headers = { authorization: `Bearer ${session.accessToken}` };

  return {
    app,
    user,
    session,
    boardId,
    listId,
    cardId,
    tx,
    repository,
    allocator,
    service,
    url,
    headers,
    getCurrentTitle: () => currentTitle,
    getCurrentDescription: () => currentDescription,
  };
}

describe('[PBI-023] API Sửa nhanh tiêu đề thẻ Inline (PATCH /api/cards/:id)', () => {
  it('đổi tiêu đề thẻ thành công khi user là Member và trả về 200 kèm DTO', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Thiết kế UI đăng nhập' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const json = response.json();
    expect(json.data).toMatchObject({
      id: f.cardId,
      listId: f.listId,
      title: 'Thiết kế UI đăng nhập',
      position: 'a0',
    });
    expect(typeof json.data.createdAt).toBe('string');
    expect(typeof json.data.updatedAt).toBe('string');
    expect(f.getCurrentTitle()).toBe('Thiết kế UI đăng nhập');
  });

  it('đổi tiêu đề thẻ thành công khi user là Admin', async () => {
    const f = await fixture('Admin');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: '  Tiêu đề đã trim  ' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.title).toBe('Tiêu đề đã trim');
    expect(f.getCurrentTitle()).toBe('Tiêu đề đã trim');
  });

  it('cập nhật Markdown description bằng PATCH và trả về description đã lưu', async () => {
    const f = await fixture('Member');
    const description = '# Kế hoạch\n\n- [x] Hoàn tất';
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { description },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      id: f.cardId,
      listId: f.listId,
      title: 'Thiết kế giao diện Đăng nhập',
      description,
    });
    expect(f.tx.updateDescription).toHaveBeenCalledExactlyOnceWith(f.cardId, description);
    expect(f.getCurrentDescription()).toBe(description);
  });

  it('từ chối mô tả vượt quá giới hạn 10.000 ký tự', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { description: 'a'.repeat(10_001) },
    });

    expect(response.statusCode).toBe(400);
    expect(f.tx.updateDescription).not.toHaveBeenCalled();
  });

  it('thất bại khi tiêu đề mới để trống: trả về 400 kèm thông báo Gherkin chính xác', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: '' },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.message).toBe('Tiêu đề thẻ không được để trống');
    // Đảm bảo tiêu đề cũ không bị thay đổi
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('thất bại khi tiêu đề mới chỉ chứa khoảng trắng: trả về 400 kèm thông báo Gherkin chính xác', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: '   ' },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.message).toBe('Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng');
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('thất bại khi tiêu đề mới vượt quá 255 ký tự: trả về 400 kèm thông báo chính xác', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'a'.repeat(256) },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body.error.message).toBe('Tiêu đề thẻ quá dài, tối đa 255 ký tự');
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('chặn yêu cầu chưa xác thực: trả về HTTP 401', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      payload: { title: 'No auth' },
    });

    expect(response.statusCode).toBe(401);
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('chặn Observer bằng Guard PBI-009: trả về HTTP 403', async () => {
    const f = await fixture('Observer');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Observer change' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('chặn người dùng ngoài Board: trả về HTTP 403', async () => {
    const f = await fixture(null);
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Non-member change' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toBe('Không đủ quyền thực hiện thao tác.');
    expect(f.getCurrentTitle()).toBe('Thiết kế giao diện Đăng nhập');
  });

  it('trả về HTTP 404 khi thẻ không tồn tại', async () => {
    const f = await fixture('Member');
    f.tx.resources.findCard = vi.fn(async () => null);

    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Non-existent card' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.message).toBe('Không tìm thấy thẻ.');
  });

  it('từ chối params cardId không phải UUID hợp lệ bằng 400', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: '/api/cards/not-a-uuid',
      headers: f.headers,
      payload: { title: 'Valid title' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('từ chối các trường lạ trong body với 400', async () => {
    const f = await fixture('Member');
    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Valid title', role: 'Admin' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('xử lý lỗi hệ thống bất ngờ: trả về 500 kèm thông báo chuẩn', async () => {
    const f = await fixture('Member');
    f.tx.updateTitle = vi.fn(async () => {
      throw new Error('Database connection unexpectedly severed');
    });

    const response = await f.app.inject({
      method: 'PATCH',
      url: f.url,
      headers: f.headers,
      payload: { title: 'Crash test' },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.message).toBe('Đã xảy ra lỗi trong quá trình đổi tên. Vui lòng thử lại sau.');
  });
});
