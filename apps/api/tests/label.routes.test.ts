import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { BoardRole, BoardRoleReader } from '../src/authorization/contracts.js';
import type { LabelRecord, LabelRepository } from '../src/labels/label.contracts.js';
import { createLabelService } from '../src/labels/label.service.js';
import { labelRoutes } from '../src/labels/label.routes.js';
import { createTokens } from '../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from './helpers.js';

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

class MockLabelRepository implements LabelRepository {
  public labels: Map<string, LabelRecord> = new Map();
  public cards: Map<string, { id: string; listId: string; boardId: string }> = new Map();
  public cardLabels: Set<string> = new Set();

  async findLabel(labelId: string): Promise<LabelRecord | null> {
    return this.labels.get(labelId) ?? null;
  }

  async findLabelsByBoard(boardId: string): Promise<LabelRecord[]> {
    return Array.from(this.labels.values()).filter(l => l.boardId === boardId);
  }

  async findLabelByName(boardId: string, name: string): Promise<LabelRecord | null> {
    const trimmedLower = name.trim().toLowerCase();
    for (const l of this.labels.values()) {
      if (l.boardId === boardId && l.name.trim().toLowerCase() === trimmedLower) {
        return l;
      }
    }
    return null;
  }

  async createLabel(data: { boardId: string; name: string; color: string }): Promise<LabelRecord> {
    const record: LabelRecord = {
      id: randomUUID(),
      boardId: data.boardId,
      name: data.name.trim(),
      color: data.color.trim(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.labels.set(record.id, record);
    return record;
  }

  async updateLabel(labelId: string, data: { name?: string; color?: string }): Promise<LabelRecord | null> {
    const existing = this.labels.get(labelId);
    if (!existing) return null;
    const updated: LabelRecord = {
      ...existing,
      name: data.name !== undefined ? data.name.trim() : existing.name,
      color: data.color !== undefined ? data.color.trim() : existing.color,
      updatedAt: new Date(),
    };
    this.labels.set(labelId, updated);
    return updated;
  }

  async deleteLabel(labelId: string): Promise<boolean> {
    const deleted = this.labels.delete(labelId);
    if (deleted) {
      for (const entry of Array.from(this.cardLabels)) {
        if (entry.endsWith(`:${labelId}`)) {
          this.cardLabels.delete(entry);
        }
      }
    }
    return deleted;
  }

  async findCard(cardId: string): Promise<{ id: string; listId: string; boardId: string } | null> {
    return this.cards.get(cardId) ?? null;
  }

  async getCardLabels(cardId: string): Promise<LabelRecord[]> {
    const result: LabelRecord[] = [];
    for (const entry of this.cardLabels) {
      const [cId, lId] = entry.split(':');
      if (cId === cardId) {
        const label = this.labels.get(lId);
        if (label) result.push(label);
      }
    }
    return result;
  }

  async assignLabelToCard(cardId: string, labelId: string): Promise<boolean> {
    this.cardLabels.add(`${cardId}:${labelId}`);
    return true;
  }

  async unassignLabelFromCard(cardId: string, labelId: string): Promise<boolean> {
    return this.cardLabels.delete(`${cardId}:${labelId}`);
  }

  async isLabelAssigned(cardId: string, labelId: string): Promise<boolean> {
    return this.cardLabels.has(`${cardId}:${labelId}`);
  }
}

async function createTestContext(role: BoardRole | null = 'Member') {
  const settings = config();
  const user = fixtureUser(null);
  const authRepo = new MemoryRepository();
  authRepo.users.set(user.id, user);
  const now = () => new Date('2026-11-03T00:00:00Z');
  const session = await createTokens(settings, now).issue(user.id);

  const boardId = randomUUID();
  const otherBoardId = randomUUID();
  const cardId = randomUUID();

  const repo = new MockLabelRepository();
  repo.cards.set(cardId, { id: cardId, listId: randomUUID(), boardId });

  const roleReader: BoardRoleReader = {
    async findRole({ userId: uid, boardId: bid }) {
      if (role === null) return null;
      if (uid === user.id && (bid === boardId || bid === otherBoardId)) {
        return { userId: uid, boardId: bid, role };
      }
      return null;
    },
  };

  const labelService = createLabelService(repo, roleReader);

  const app = await buildApp({
    config: settings,
    repo: authRepo,
    now,
    passwords: { hash: async () => 'unused', verify: async () => false },
  });
  apps.push(app);

  app.register(labelRoutes, { service: labelService });
  await app.ready();

  const headers = { authorization: `Bearer ${session.accessToken}` };

  return { app, user, session, boardId, otherBoardId, cardId, repo, labelService, headers };
}

describe('PBI-014: Label HTTP Routes', () => {
  it('POST /api/boards/:boardId/labels - tạo nhãn mới thành công trả về 201', async () => {
    const ctx = await createTestContext('Member');

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/labels`,
      headers: ctx.headers,
      payload: { name: 'Bug', color: 'Đỏ' },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.data).toMatchObject({
      boardId: ctx.boardId,
      name: 'Bug',
      color: 'Đỏ',
    });
    expect(typeof body.data.id).toBe('string');
  });

  it('GET /api/boards/:boardId/labels - lấy danh sách nhãn của bảng trả về 200', async () => {
    const ctx = await createTestContext('Member');
    await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/labels`,
      headers: ctx.headers,
      payload: { name: 'Bug', color: 'Đỏ' },
    });

    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/boards/${ctx.boardId}/labels`,
      headers: ctx.headers,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].name).toBe('Bug');
  });

  it('PATCH /api/boards/:boardId/labels/:labelId - sửa nhãn thành công trả về 200', async () => {
    const ctx = await createTestContext('Member');
    const created = await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, {
      name: 'Bug',
      color: 'Đỏ',
    });

    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/boards/${ctx.boardId}/labels/${created.id}`,
      headers: ctx.headers,
      payload: { name: 'Lỗi', color: 'Cam' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.name).toBe('Lỗi');
    expect(body.data.color).toBe('Cam');
  });

  it('DELETE /api/boards/:boardId/labels/:labelId - xóa nhãn thành công trả về 200', async () => {
    const ctx = await createTestContext('Member');
    const created = await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, {
      name: 'Lỗi',
      color: 'Cam',
    });

    const res = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/boards/${ctx.boardId}/labels/${created.id}`,
      headers: ctx.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ message: 'Đã xóa nhãn thành công.' });
  });

  it('POST /api/cards/:cardId/labels - gán nhãn vào thẻ thành công trả về 200', async () => {
    const ctx = await createTestContext('Member');
    const feature = await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, {
      name: 'Feature',
      color: 'Xanh lá',
    });

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/cards/${ctx.cardId}/labels`,
      headers: ctx.headers,
      payload: { labelId: feature.id },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].name).toBe('Feature');
  });

  it('GET /api/cards/:cardId/labels - lấy danh sách nhãn của thẻ trả về 200', async () => {
    const ctx = await createTestContext('Member');
    const bug = await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, {
      name: 'Bug',
      color: 'Đỏ',
    });
    await ctx.labelService.assignLabelToCard(ctx.user.id, ctx.cardId, bug.id);

    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/cards/${ctx.cardId}/labels`,
      headers: ctx.headers,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].name).toBe('Bug');
  });

  it('DELETE /api/cards/:cardId/labels/:labelId - gỡ nhãn khỏi thẻ trả về 200', async () => {
    const ctx = await createTestContext('Member');
    const bug = await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, {
      name: 'Bug',
      color: 'Đỏ',
    });
    await ctx.labelService.assignLabelToCard(ctx.user.id, ctx.cardId, bug.id);

    const res = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/cards/${ctx.cardId}/labels/${bug.id}`,
      headers: ctx.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ message: 'Đã gỡ nhãn khỏi thẻ thành công.' });
  });

  it('từ chối yêu cầu không có token với 401', async () => {
    const ctx = await createTestContext('Member');

    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/boards/${ctx.boardId}/labels`,
    });

    expect(res.statusCode).toBe(401);
  });

  it('từ chối Observer sửa đổi nhãn với 403', async () => {
    const ctx = await createTestContext('Observer');

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/labels`,
      headers: ctx.headers,
      payload: { name: 'Bug', color: 'Đỏ' },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('từ chối tạo trùng tên nhãn trong board với 409', async () => {
    const ctx = await createTestContext('Member');
    await ctx.labelService.createLabel(ctx.user.id, ctx.boardId, { name: 'Bug', color: 'Đỏ' });

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/boards/${ctx.boardId}/labels`,
      headers: ctx.headers,
      payload: { name: 'BUG', color: 'Cam' },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: 'LABEL_NAME_EXISTS',
    });
  });

  it('từ chối gán nhãn khác board vào thẻ với 400', async () => {
    const ctx = await createTestContext('Member');
    const otherLabel = await ctx.labelService.createLabel(ctx.user.id, ctx.otherBoardId, {
      name: 'Other',
      color: 'Xanh',
    });

    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/cards/${ctx.cardId}/labels`,
      headers: ctx.headers,
      payload: { labelId: otherLabel.id },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'CROSS_BOARD_LABEL_ASSIGNMENT',
    });
  });
});

