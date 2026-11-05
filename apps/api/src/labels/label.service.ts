import { z } from 'zod';
import type { BoardRoleReader } from '../authorization/contracts.js';
import type { LabelDto, LabelRecord, LabelRepository } from './label.contracts.js';
import {
  createLabelSchema,
  updateLabelSchema,
  type CreateLabelInput,
  type UpdateLabelInput,
} from './label.schema.js';

export type LabelErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'BOARD_NOT_FOUND'
  | 'CARD_NOT_FOUND'
  | 'LABEL_NOT_FOUND'
  | 'LABEL_NAME_EXISTS'
  | 'CROSS_BOARD_LABEL_ASSIGNMENT';

export class LabelError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 409 | 500,
    public readonly code: LabelErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LabelError';
  }
}

function toDto(record: LabelRecord): LabelDto {
  return {
    id: record.id,
    boardId: record.boardId,
    name: record.name,
    color: record.color,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

const uuidSchema = z.string().uuid().transform(val => val.toLowerCase());

export function createLabelService(repo: LabelRepository, roles: BoardRoleReader) {
  function validateActor(userId: string | null | undefined): string {
    const parsed = uuidSchema.safeParse(userId);
    if (!parsed.success) {
      throw new LabelError(401, 'UNAUTHENTICATED', 'Yêu cầu đăng nhập.');
    }
    return parsed.data;
  }

  async function checkBoardAccess(userId: string, boardId: string, writeRequired = false): Promise<string> {
    const roleRecord = await roles.findRole({ userId, boardId });
    if (!roleRecord) {
      throw new LabelError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập bảng này.');
    }
    if (writeRequired && roleRecord.role === 'Observer') {
      throw new LabelError(403, 'FORBIDDEN', 'Người quan sát (Observer) không có quyền thực hiện thao tác này.');
    }
    return roleRecord.role;
  }

  return {
    async getBoardLabels(actorUserId: string | null | undefined, boardId: string): Promise<LabelDto[]> {
      const uid = validateActor(actorUserId);
      const bId = uuidSchema.parse(boardId);
      await checkBoardAccess(uid, bId, false);
      const records = await repo.findLabelsByBoard(bId);
      return records.map(toDto);
    },

    async createLabel(
      actorUserId: string | null | undefined,
      boardId: string,
      input: unknown,
    ): Promise<LabelDto> {
      const uid = validateActor(actorUserId);
      const bId = uuidSchema.parse(boardId);
      await checkBoardAccess(uid, bId, true);

      const parsed = createLabelSchema.safeParse(input);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new LabelError(400, 'VALIDATION_ERROR', firstIssue?.message ?? 'Dữ liệu nhãn không hợp lệ.');
      }

      // Check duplicate name within the same board
      const existing = await repo.findLabelByName(bId, parsed.data.name);
      if (existing) {
        throw new LabelError(409, 'LABEL_NAME_EXISTS', 'Tên nhãn đã tồn tại trong bảng này.');
      }

      const created = await repo.createLabel({
        boardId: bId,
        name: parsed.data.name,
        color: parsed.data.color,
      });

      return toDto(created);
    },

    async updateLabel(
      actorUserId: string | null | undefined,
      boardId: string,
      labelId: string,
      input: unknown,
    ): Promise<LabelDto> {
      const uid = validateActor(actorUserId);
      const bId = uuidSchema.parse(boardId);
      const lId = uuidSchema.parse(labelId);
      await checkBoardAccess(uid, bId, true);

      const parsed = updateLabelSchema.safeParse(input);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new LabelError(400, 'VALIDATION_ERROR', firstIssue?.message ?? 'Dữ liệu nhãn không hợp lệ.');
      }

      const label = await repo.findLabel(lId);
      if (!label || label.boardId !== bId) {
        throw new LabelError(404, 'LABEL_NOT_FOUND', 'Không tìm thấy nhãn trong bảng.');
      }

      if (parsed.data.name && parsed.data.name.toLowerCase() !== label.name.toLowerCase()) {
        const existing = await repo.findLabelByName(bId, parsed.data.name);
        if (existing && existing.id !== lId) {
          throw new LabelError(409, 'LABEL_NAME_EXISTS', 'Tên nhãn đã tồn tại trong bảng này.');
        }
      }

      const updated = await repo.updateLabel(lId, parsed.data);
      if (!updated) {
        throw new LabelError(404, 'LABEL_NOT_FOUND', 'Không tìm thấy nhãn trong bảng.');
      }

      return toDto(updated);
    },

    async deleteLabel(
      actorUserId: string | null | undefined,
      boardId: string,
      labelId: string,
    ): Promise<{ success: true }> {
      const uid = validateActor(actorUserId);
      const bId = uuidSchema.parse(boardId);
      const lId = uuidSchema.parse(labelId);
      await checkBoardAccess(uid, bId, true);

      const label = await repo.findLabel(lId);
      if (!label || label.boardId !== bId) {
        throw new LabelError(404, 'LABEL_NOT_FOUND', 'Không tìm thấy nhãn trong bảng.');
      }

      await repo.deleteLabel(lId);
      return { success: true };
    },

    async getCardLabels(actorUserId: string | null | undefined, cardId: string): Promise<LabelDto[]> {
      const uid = validateActor(actorUserId);
      const cId = uuidSchema.parse(cardId);
      const card = await repo.findCard(cId);
      if (!card) {
        throw new LabelError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }

      await checkBoardAccess(uid, card.boardId, false);
      const records = await repo.getCardLabels(cId);
      return records.map(toDto);
    },

    async assignLabelToCard(
      actorUserId: string | null | undefined,
      cardId: string,
      labelId: string,
    ): Promise<LabelDto[]> {
      const uid = validateActor(actorUserId);
      const cId = uuidSchema.parse(cardId);
      const lId = uuidSchema.parse(labelId);

      const card = await repo.findCard(cId);
      if (!card) {
        throw new LabelError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }

      await checkBoardAccess(uid, card.boardId, true);

      const label = await repo.findLabel(lId);
      if (!label) {
        throw new LabelError(404, 'LABEL_NOT_FOUND', 'Không tìm thấy nhãn.');
      }

      // Check cross-board assignment
      if (label.boardId !== card.boardId) {
        throw new LabelError(400, 'CROSS_BOARD_LABEL_ASSIGNMENT', 'Nhãn không thuộc về cùng Bảng với thẻ.');
      }

      const alreadyAssigned = await repo.isLabelAssigned(cId, lId);
      if (!alreadyAssigned) {
        await repo.assignLabelToCard(cId, lId);
      }

      const updatedRecords = await repo.getCardLabels(cId);
      return updatedRecords.map(toDto);
    },

    async unassignLabelFromCard(
      actorUserId: string | null | undefined,
      cardId: string,
      labelId: string,
    ): Promise<{ success: true }> {
      const uid = validateActor(actorUserId);
      const cId = uuidSchema.parse(cardId);
      const lId = uuidSchema.parse(labelId);

      const card = await repo.findCard(cId);
      if (!card) {
        throw new LabelError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }

      await checkBoardAccess(uid, card.boardId, true);
      await repo.unassignLabelFromCard(cId, lId);

      return { success: true };
    },
  };
}

