import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { desc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Database } from '../db/db.js';
import { activityLogs, cards, lists, users } from '../db/schema.js';
import type { ActivityLogRecord, ActivityRepository, ActivityType } from './activity.contracts.js';

export function createActivityRepository(dbOrPool: Database | pg.Pool): ActivityRepository {
  const db: Database = 'select' in dbOrPool
    ? (dbOrPool as Database)
    : drizzle(dbOrPool as pg.Pool);

  return {
    async createActivity(input): Promise<ActivityLogRecord> {
      const [row] = await db
        .insert(activityLogs)
        .values({
          ...(input.id ? { id: input.id } : {}),
          cardId: input.cardId,
          actorUserId: input.actorUserId,
          action: input.action,
          description: input.description,
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        })
        .returning();

      let actorName = 'Hệ thống';
      let actorAvatarUrl: string | null = null;
      if (row.actorUserId) {
        const [userRow] = await db
          .select({ fullName: users.fullName, avatarUrl: users.avatarUrl })
          .from(users)
          .where(eq(users.id, row.actorUserId));
        if (userRow?.fullName) {
          actorName = userRow.fullName;
        }
        actorAvatarUrl = userRow?.avatarUrl ?? null;
      }

      return {
        id: row.id,
        cardId: row.cardId,
        actorUserId: row.actorUserId,
        actorName,
        actorAvatarUrl,
        action: row.action as ActivityType,
        description: row.description,
        createdAt: row.createdAt,
      };
    },

    async findByCardId(cardId: string, limit = 50): Promise<ActivityLogRecord[]> {
      const rows = await db
        .select({
          id: activityLogs.id,
          cardId: activityLogs.cardId,
          actorUserId: activityLogs.actorUserId,
          actorName: users.fullName,
          actorAvatarUrl: users.avatarUrl,
          action: activityLogs.action,
          description: activityLogs.description,
          createdAt: activityLogs.createdAt,
        })
        .from(activityLogs)
        .leftJoin(users, eq(activityLogs.actorUserId, users.id))
        .where(eq(activityLogs.cardId, cardId))
        .orderBy(desc(activityLogs.createdAt))
        .limit(limit);

      return rows.map(r => ({
        id: r.id,
        cardId: r.cardId,
        actorUserId: r.actorUserId,
        actorName: r.actorName ?? 'Hệ thống',
        actorAvatarUrl: r.actorAvatarUrl ?? null,
        action: r.action as ActivityType,
        description: r.description,
        createdAt: r.createdAt,
      }));
    },

    async findCardWithBoard(cardId: string): Promise<{ id: string; boardId: string; title: string; listId?: string } | null> {
      const [row] = await db
        .select({
          id: cards.id,
          title: cards.title,
          listId: cards.listId,
          boardId: lists.boardId,
        })
        .from(cards)
        .innerJoin(lists, eq(cards.listId, lists.id))
        .where(eq(cards.id, cardId));

      return row ?? null;
    },

    async findUserName(userId: string): Promise<string | null> {
      const [userRow] = await db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, userId));
      return userRow?.fullName ?? null;
    },

    async findListTitle(listId: string): Promise<string | null> {
      const [listRow] = await db
        .select({ title: lists.title })
        .from(lists)
        .where(eq(lists.id, listId));
      return listRow?.title ?? null;
    },
  };
}

export function createActivityMemoryRepository(): ActivityRepository & {
  logs: ActivityLogRecord[];
  cards: Map<string, { id: string; boardId: string; title: string; listId?: string }>;
  users: Map<string, { id: string; fullName: string }>;
  lists: Map<string, { id: string; title: string; boardId: string }>;
} {
  const logs: ActivityLogRecord[] = [];
  const cardsMap = new Map<string, { id: string; boardId: string; title: string; listId?: string }>();
  const usersMap = new Map<string, { id: string; fullName: string }>();
  const listsMap = new Map<string, { id: string; title: string; boardId: string }>();

  return {
    logs,
    cards: cardsMap,
    users: usersMap,
    lists: listsMap,

    async createActivity(input): Promise<ActivityLogRecord> {
      const id = input.id ?? randomUUID();
      let actorName = 'Hệ thống';
      if (input.actorUserId && usersMap.has(input.actorUserId)) {
        actorName = usersMap.get(input.actorUserId)!.fullName;
      }

      const record: ActivityLogRecord = {
        id,
        cardId: input.cardId,
        actorUserId: input.actorUserId,
        actorName,
        action: input.action,
        description: input.description,
        createdAt: input.createdAt ?? new Date(),
      };

      logs.push(record);
      return record;
    },

    async findByCardId(cardId: string, limit = 50): Promise<ActivityLogRecord[]> {
      return logs
        .filter(l => l.cardId === cardId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
    },

    async findCardWithBoard(cardId: string): Promise<{ id: string; boardId: string; title: string; listId?: string } | null> {
      return cardsMap.get(cardId) ?? null;
    },

    async findUserName(userId: string): Promise<string | null> {
      return usersMap.get(userId)?.fullName ?? null;
    },

    async findListTitle(listId: string): Promise<string | null> {
      return listsMap.get(listId)?.title ?? null;
    },
  };
}
