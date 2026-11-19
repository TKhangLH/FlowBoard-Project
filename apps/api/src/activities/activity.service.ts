import { z } from 'zod';
import type { AuthenticatedActor, BoardRoleReader } from '../authorization/contracts.js';
import type { ActivityLogDto, ActivityLogRecord, ActivityRepository, ActivityType } from './activity.contracts.js';
import { activityCardParamsSchema, activityQuerySchema } from './activity.schema.js';

export class ActivityError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 500,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ActivityError';
  }
}

const actorSchema = z.object({ userId: z.string().uuid().transform(value => value.toLowerCase()) }).strict();

export function createActivityService(
  repository: ActivityRepository,
  boardRoleReader?: BoardRoleReader,
  now: () => Date = () => new Date(),
) {
  async function resolveActorName(actorUserId: string | null, explicitName?: string): Promise<string> {
    if (explicitName && explicitName.trim().length > 0) return explicitName;
    if (!actorUserId) return 'Hệ thống';
    if (repository.findUserName) {
      const name = await repository.findUserName(actorUserId);
      if (name && name.trim().length > 0) return name;
    }
    return 'Thành viên';
  }

  return {
    async getCardActivities(
      actor: AuthenticatedActor | null | undefined,
      cardId: unknown,
      queryLimit?: unknown,
    ): Promise<ActivityLogDto[]> {
      const identity = actorSchema.safeParse(actor);
      if (!identity.success) {
        throw new ActivityError(401, 'UNAUTHENTICATED', 'Yêu cầu đăng nhập.');
      }

      const paramsParsed = activityCardParamsSchema.safeParse({ cardId });
      if (!paramsParsed.success) {
        throw new ActivityError(400, 'VALIDATION_ERROR', 'Mã thẻ không hợp lệ.');
      }

      const card = await repository.findCardWithBoard(paramsParsed.data.cardId);
      if (!card) {
        throw new ActivityError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }

      if (boardRoleReader) {
        const membership = await boardRoleReader.findRole({
          userId: identity.data.userId,
          boardId: card.boardId,
        });

        if (!membership || !membership.role) {
          throw new ActivityError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }
      }

      let limit = 50;
      if (queryLimit !== undefined) {
        const queryParsed = activityQuerySchema.safeParse({ limit: queryLimit });
        if (queryParsed.success) {
          limit = queryParsed.data.limit;
        } else {
          throw new ActivityError(400, 'VALIDATION_ERROR', 'Tham số giới hạn không hợp lệ.');
        }
      }

      const records = await repository.findByCardId(paramsParsed.data.cardId, limit);

      return records.map(r => ({
        id: r.id,
        cardId: r.cardId,
        actorId: r.actorUserId,
        actorName: r.actorName,
        type: r.action,
        content: r.description,
        createdAt: r.createdAt.toISOString(),
      }));
    },

    async recordActivity(input: {
      cardId: string;
      actorUserId: string | null;
      action: ActivityType;
      description: string;
      createdAt?: Date;
    }): Promise<ActivityLogRecord> {
      return repository.createActivity(input);
    },

    async findCard(cardId: string) {
      return repository.findCardWithBoard(cardId);
    },

    async findListTitle(listId: string) {
      return repository.findListTitle ? repository.findListTitle(listId) : null;
    },

    async logCardCreated(cardId: string, actorUserId: string | null, actorName?: string, cardTitle?: string, createdAt?: Date) {
      const name = await resolveActorName(actorUserId, actorName);
      const title = cardTitle ?? (await repository.findCardWithBoard(cardId))?.title ?? 'thẻ';
      return repository.createActivity({
        cardId,
        actorUserId,
        action: 'CARD_CREATED',
        description: `${name} đã tạo thẻ '${title}'`,
        createdAt: createdAt ?? now(),
      });
    },

    async logCardRenamed(cardId: string, actorUserId: string | null, actorName?: string, oldTitle?: string, newTitle?: string, createdAt?: Date) {
      const name = await resolveActorName(actorUserId, actorName);
      return repository.createActivity({
        cardId,
        actorUserId,
        action: 'CARD_RENAMED',
        description: `${name} đã đổi tên thẻ từ '${oldTitle ?? ''}' thành '${newTitle ?? ''}'`,
        createdAt: createdAt ?? now(),
      });
    },

    async logCardMoved(cardId: string, actorUserId: string | null, actorName?: string, cardTitle?: string, fromListTitle?: string, toListTitle?: string, createdAt?: Date) {
      const name = await resolveActorName(actorUserId, actorName);
      const title = cardTitle ?? (await repository.findCardWithBoard(cardId))?.title ?? 'thẻ';
      return repository.createActivity({
        cardId,
        actorUserId,
        action: 'CARD_MOVED',
        description: `${name} đã di chuyển thẻ '${title}' từ '${fromListTitle ?? ''}' sang '${toListTitle ?? ''}'`,
        createdAt: createdAt ?? now(),
      });
    },

    async logCardDescriptionUpdated(cardId: string, actorUserId: string | null, actorName?: string, cardTitle?: string, createdAt?: Date) {
      const name = await resolveActorName(actorUserId, actorName);
      const title = cardTitle ?? (await repository.findCardWithBoard(cardId))?.title ?? 'thẻ';
      return repository.createActivity({
        cardId,
        actorUserId,
        action: 'CARD_DESCRIPTION_UPDATED',
        description: `${name} đã cập nhật mô tả của thẻ '${title}'`,
        createdAt: createdAt ?? now(),
      });
    },

    async logCardDueDateUpdated(cardId: string, actorUserId: string | null, actorName?: string, cardTitle?: string, dueDateFormatted?: string, createdAt?: Date) {
      const name = await resolveActorName(actorUserId, actorName);
      const title = cardTitle ?? (await repository.findCardWithBoard(cardId))?.title ?? 'thẻ';
      return repository.createActivity({
        cardId,
        actorUserId,
        action: 'CARD_DUE_DATE_UPDATED',
        description: `${name} đã thay đổi hạn chót của thẻ '${title}' thành ${dueDateFormatted ?? ''}`,
        createdAt: createdAt ?? now(),
      });
    },
  };
}
