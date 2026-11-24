import type { BoardRoleReader } from '../authorization/contracts.js';

export type ActivityType =
  | 'ATTACHMENT_ADDED'
  | 'ATTACHMENT_REMOVED'
  | 'CARD_CREATED'
  | 'CARD_RENAMED'
  | 'CARD_MOVED'
  | 'CARD_DESCRIPTION_UPDATED'
  | 'CARD_DUE_DATE_UPDATED';

export interface ActivityLogRecord {
  id: string;
  cardId: string;
  actorUserId: string | null;
  actorName: string;
  actorAvatarUrl?: string | null;
  action: ActivityType;
  description: string;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
}

export interface ActivityLogDto {
  id: string;
  cardId: string;
  actorId: string | null;
  actorName: string;
  actorAvatarUrl?: string | null;
  type: ActivityType;
  content: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface ActivityRepository {
  createActivity(input: {
    id?: string;
    cardId: string;
    actorUserId: string | null;
    action: ActivityType;
    description: string;
    metadata?: Record<string, unknown> | null;
    createdAt?: Date;
  }): Promise<ActivityLogRecord>;

  findByCardId(cardId: string, limit?: number): Promise<ActivityLogRecord[]>;

  findCardWithBoard(cardId: string): Promise<{ id: string; boardId: string; title: string; listId?: string } | null>;

  findUserName?(userId: string): Promise<string | null>;

  findListTitle?(listId: string): Promise<string | null>;
}

export interface ActivityServiceOptions {
  repository: ActivityRepository;
  boardRoleReader?: BoardRoleReader;
}
