import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { BoardRole, BoardRoleReader } from '../src/authorization/contracts.js';
import type { LabelRecord, LabelRepository } from '../src/labels/label.contracts.js';
import { createLabelService, LabelError } from '../src/labels/label.service.js';

class InMemoryLabelRepository implements LabelRepository {
  public labels: Map<string, LabelRecord> = new Map();
  public cards: Map<string, { id: string; listId: string; boardId: string }> = new Map();
  public cardLabels: Set<string> = new Set(); // "cardId:labelId"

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
      // Cascade delete card_labels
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

describe('PBI-014: Label Service - BDD Scenarios & Business Rules', () => {
  let repo: InMemoryLabelRepository;
  let userRoles: Map<string, BoardRole>;
  let roleReader: BoardRoleReader;
  let service: ReturnType<typeof createLabelService>;

  const userId = randomUUID();
  const boardId = randomUUID();
  const otherBoardId = randomUUID();
  const cardId = randomUUID();

  beforeEach(() => {
    repo = new InMemoryLabelRepository();
    userRoles = new Map();
    userRoles.set(`${userId}:${boardId}`, 'Member');
    userRoles.set(`${userId}:${otherBoardId}`, 'Member');

    roleReader = {
      async findRole({ userId: uid, boardId: bid }) {
        const role = userRoles.get(`${uid}:${bid}`);
        return role ? { userId: uid, boardId: bid, role } : null;
      },
    };

    service = createLabelService(repo, roleReader);

    // Seed card in boardId
    repo.cards.set(cardId, {
      id: cardId,
      listId: randomUUID(),
      boardId,
    });
  });

  describe('Scenario 1: Tạo nhãn mới trong Board', () => {
    it('tạo nhãn "Bug" với màu "Đỏ" thành công', async () => {
      const label = await service.createLabel(userId, boardId, {
        name: 'Bug',
        color: 'Đỏ',
      });

      expect(label).toMatchObject({
        boardId,
        name: 'Bug',
        color: 'Đỏ',
      });
      expect(typeof label.id).toBe('string');
      expect(typeof label.createdAt).toBe('string');
      expect(typeof label.updatedAt).toBe('string');

      const boardLabels = await service.getBoardLabels(userId, boardId);
      expect(boardLabels).toHaveLength(1);
      expect(boardLabels[0].name).toBe('Bug');
      expect(boardLabels[0].color).toBe('Đỏ');
    });

    it('tự động cắt khoảng trắng đầu cuối của tên và màu sắc', async () => {
      const label = await service.createLabel(userId, boardId, {
        name: '  Feature Request   ',
        color: '  #00FF00  ',
      });

      expect(label.name).toBe('Feature Request');
      expect(label.color).toBe('#00FF00');
    });
  });

  describe('Scenario 2: Chỉnh sửa nhãn hiện có', () => {
    it('cập nhật tên thành "Lỗi" và màu sắc thành "Cam"', async () => {
      const bug = await service.createLabel(userId, boardId, { name: 'Bug', color: 'Đỏ' });

      const updated = await service.updateLabel(userId, boardId, bug.id, {
        name: 'Lỗi',
        color: 'Cam',
      });

      expect(updated.id).toBe(bug.id);
      expect(updated.name).toBe('Lỗi');
      expect(updated.color).toBe('Cam');

      const boardLabels = await service.getBoardLabels(userId, boardId);
      expect(boardLabels[0].name).toBe('Lỗi');
      expect(boardLabels[0].color).toBe('Cam');
    });

    it('cho phép chỉ sửa màu sắc mà giữ nguyên tên', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Bug', color: 'Đỏ' });
      const updated = await service.updateLabel(userId, boardId, label.id, { color: 'Vàng' });
      expect(updated.name).toBe('Bug');
      expect(updated.color).toBe('Vàng');
    });
  });

  describe('Scenario 3: Xóa một nhãn khỏi Board', () => {
    it('xóa nhãn khỏi board và tự động gỡ khỏi tất cả các thẻ đang gắn nó', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Lỗi', color: 'Cam' });
      await service.assignLabelToCard(userId, cardId, label.id);

      // Verify card has label
      let cardLabels = await service.getCardLabels(userId, cardId);
      expect(cardLabels).toHaveLength(1);

      // Delete label
      const result = await service.deleteLabel(userId, boardId, label.id);
      expect(result).toEqual({ success: true });

      // Label no longer in board
      const boardLabels = await service.getBoardLabels(userId, boardId);
      expect(boardLabels).toHaveLength(0);

      // Label automatically unlinked from card
      cardLabels = await service.getCardLabels(userId, cardId);
      expect(cardLabels).toHaveLength(0);
    });
  });

  describe('Scenario 4 & 5: Gán một hoặc nhiều nhãn vào thẻ', () => {
    it('gán một nhãn "Feature" với màu "Xanh lá" vào thẻ', async () => {
      const feature = await service.createLabel(userId, boardId, { name: 'Feature', color: 'Xanh lá' });
      const labels = await service.assignLabelToCard(userId, cardId, feature.id);

      expect(labels).toHaveLength(1);
      expect(labels[0].name).toBe('Feature');
      expect(labels[0].color).toBe('Xanh lá');
    });

    it('gán nhiều nhãn ("Feature" và "Urgent") vào cùng một thẻ', async () => {
      const feature = await service.createLabel(userId, boardId, { name: 'Feature', color: 'Xanh lá' });
      const urgent = await service.createLabel(userId, boardId, { name: 'Urgent', color: 'Đỏ' });

      await service.assignLabelToCard(userId, cardId, feature.id);
      const labels = await service.assignLabelToCard(userId, cardId, urgent.id);

      expect(labels).toHaveLength(2);
      const names = labels.map(l => l.name);
      expect(names).toContain('Feature');
      expect(names).toContain('Urgent');
    });

    it('gán nhãn đã tồn tại trên thẻ là idempotent (không bị trùng lặp)', async () => {
      const feature = await service.createLabel(userId, boardId, { name: 'Feature', color: 'Xanh lá' });
      await service.assignLabelToCard(userId, cardId, feature.id);
      const labels = await service.assignLabelToCard(userId, cardId, feature.id);

      expect(labels).toHaveLength(1);
    });

    it('cho phép gỡ nhãn khỏi thẻ thủ công', async () => {
      const feature = await service.createLabel(userId, boardId, { name: 'Feature', color: 'Xanh lá' });
      await service.assignLabelToCard(userId, cardId, feature.id);

      const unassignRes = await service.unassignLabelFromCard(userId, cardId, feature.id);
      expect(unassignRes).toEqual({ success: true });

      const cardLabels = await service.getCardLabels(userId, cardId);
      expect(cardLabels).toHaveLength(0);
    });
  });

  describe('Scenario 6: Hiển thị danh sách nhãn trên thẻ (Kanban & Modal)', () => {
    it('lấy danh sách nhãn của thẻ trả về đúng thông tin cho FE render', async () => {
      const bug = await service.createLabel(userId, boardId, { name: 'Bug', color: 'Đỏ' });
      await service.assignLabelToCard(userId, cardId, bug.id);

      const labels = await service.getCardLabels(userId, cardId);
      expect(labels).toHaveLength(1);
      expect(labels[0]).toMatchObject({
        id: bug.id,
        boardId,
        name: 'Bug',
        color: 'Đỏ',
      });
    });
  });

  describe('Ràng buộc tính toàn vẹn dữ liệu & Edge cases', () => {
    it('chặn trùng tên nhãn trong cùng một bảng (không phân biệt hoa thường và khoảng trắng)', async () => {
      await service.createLabel(userId, boardId, { name: 'Bug', color: 'Đỏ' });

      await expect(
        service.createLabel(userId, boardId, { name: 'bug', color: 'Xanh' }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'LABEL_NAME_EXISTS',
      });

      await expect(
        service.createLabel(userId, boardId, { name: '  BUG  ', color: 'Vàng' }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'LABEL_NAME_EXISTS',
      });
    });

    it('cho phép cùng tên nhãn nhưng ở hai bảng khác nhau', async () => {
      const labelBoard1 = await service.createLabel(userId, boardId, { name: 'Bug', color: 'Đỏ' });
      const labelBoard2 = await service.createLabel(userId, otherBoardId, { name: 'Bug', color: 'Đỏ' });

      expect(labelBoard1.name).toBe('Bug');
      expect(labelBoard2.name).toBe('Bug');
      expect(labelBoard1.boardId).not.toBe(labelBoard2.boardId);
    });

    it('chặn gán chéo nhãn của bảng khác vào thẻ', async () => {
      const otherLabel = await service.createLabel(userId, otherBoardId, { name: 'Outside', color: 'Đen' });

      await expect(
        service.assignLabelToCard(userId, cardId, otherLabel.id),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'CROSS_BOARD_LABEL_ASSIGNMENT',
      });
    });

    it('chặn tên nhãn rỗng hoặc chỉ có khoảng trắng', async () => {
      await expect(
        service.createLabel(userId, boardId, { name: '   ', color: 'Đỏ' }),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
      });
    });

    it('chặn tên nhãn dài hơn 50 ký tự', async () => {
      const longName = 'A'.repeat(51);
      await expect(
        service.createLabel(userId, boardId, { name: longName, color: 'Đỏ' }),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
      });
    });

    it('chặn màu sắc rỗng', async () => {
      await expect(
        service.createLabel(userId, boardId, { name: 'Valid', color: '' }),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
      });
    });
  });

  describe('Phân quyền theo vai trò (RBAC)', () => {
    const observerId = randomUUID();

    beforeEach(() => {
      userRoles.set(`${observerId}:${boardId}`, 'Observer');
    });

    it('Người quan sát (Observer) KHÔNG được phép tạo nhãn mới', async () => {
      await expect(
        service.createLabel(observerId, boardId, { name: 'Test', color: 'Đỏ' }),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    });

    it('Người quan sát (Observer) KHÔNG được phép sửa nhãn', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Test', color: 'Đỏ' });

      await expect(
        service.updateLabel(observerId, boardId, label.id, { name: 'Updated' }),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    });

    it('Người quan sát (Observer) KHÔNG được phép xóa nhãn', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Test', color: 'Đỏ' });

      await expect(
        service.deleteLabel(observerId, boardId, label.id),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    });

    it('Người quan sát (Observer) KHÔNG được phép gán nhãn vào thẻ', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Test', color: 'Đỏ' });

      await expect(
        service.assignLabelToCard(observerId, cardId, label.id),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    });

    it('Người quan sát (Observer) ĐƯỢC phép xem danh sách nhãn của bảng và của thẻ', async () => {
      const label = await service.createLabel(userId, boardId, { name: 'Test', color: 'Đỏ' });
      await service.assignLabelToCard(userId, cardId, label.id);

      const boardLabels = await service.getBoardLabels(observerId, boardId);
      expect(boardLabels).toHaveLength(1);

      const cardLabels = await service.getCardLabels(observerId, cardId);
      expect(cardLabels).toHaveLength(1);
    });

    it('Người dùng chưa đăng nhập bị từ chối với mã 401', async () => {
      await expect(
        service.createLabel(null, boardId, { name: 'Test', color: 'Đỏ' }),
      ).rejects.toMatchObject({
        statusCode: 401,
        code: 'UNAUTHENTICATED',
      });
    });

    it('Người dùng không thuộc bảng bị từ chối với mã 403', async () => {
      const outsiderId = randomUUID();
      await expect(
        service.createLabel(outsiderId, boardId, { name: 'Test', color: 'Đỏ' }),
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
    });
  });
});

