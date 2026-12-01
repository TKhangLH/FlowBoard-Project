import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { userBoardViewConfigs } from '../db/schema.js';
import type {
  BoardViewConfigRepository,
  UpsertViewConfigInput,
  ViewConfigDto,
  ViewConfigSettings,
} from './view-configs.contracts.js';

export function createMemoryBoardViewConfigRepository(
  initialData: ViewConfigDto[] = [],
): BoardViewConfigRepository {
  const store = new Map<string, ViewConfigDto>();

  for (const item of initialData) {
    store.set(`${item.userId}:${item.boardId}:${item.viewTypeId}`, { ...item });
  }

  return {
    async listByBoardAndUser(boardId: string, userId: string): Promise<ViewConfigDto[]> {
      const results: ViewConfigDto[] = [];
      for (const item of store.values()) {
        if (item.boardId === boardId && item.userId === userId) {
          results.push({ ...item });
        }
      }
      return results;
    },

    async upsert(
      boardId: string,
      userId: string,
      viewTypeId: string,
      input: UpsertViewConfigInput,
    ): Promise<ViewConfigDto> {
      const key = `${userId}:${boardId}:${viewTypeId}`;
      const now = new Date().toISOString();

      // Khi isLastActive = true, tự động set isLastActive = false cho các view khác của board này
      if (input.isLastActive) {
        for (const [k, item] of store.entries()) {
          if (item.boardId === boardId && item.userId === userId && item.viewTypeId !== viewTypeId) {
            store.set(k, { ...item, isLastActive: false });
          }
        }
      }

      const existing = store.get(key);
      const isLastActive = input.isLastActive !== undefined
        ? input.isLastActive
        : (existing ? existing.isLastActive : false);

      const record: ViewConfigDto = {
        id: existing?.id ?? randomUUID(),
        userId,
        boardId,
        viewTypeId,
        settings: input.settings,
        isLastActive,
        updatedAt: now,
      };

      store.set(key, record);
      return { ...record };
    },

    async delete(boardId: string, userId: string, viewTypeId: string): Promise<boolean> {
      const key = `${userId}:${boardId}:${viewTypeId}`;
      const existed = store.has(key);
      store.delete(key);
      return existed;
    },
  };
}

export function createPostgresBoardViewConfigRepository(pool: Pool): BoardViewConfigRepository {
  const db = drizzle(pool);

  return {
    async listByBoardAndUser(boardId: string, userId: string): Promise<ViewConfigDto[]> {
      const rows = await db
        .select()
        .from(userBoardViewConfigs)
        .where(
          and(
            eq(userBoardViewConfigs.boardId, boardId),
            eq(userBoardViewConfigs.userId, userId),
          ),
        );

      return rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        boardId: r.boardId,
        viewTypeId: r.viewTypeId,
        settings: (r.settings ?? {}) as ViewConfigSettings,
        isLastActive: r.isLastActive,
        updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt),
      }));
    },

    async upsert(
      boardId: string,
      userId: string,
      viewTypeId: string,
      input: UpsertViewConfigInput,
    ): Promise<ViewConfigDto> {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"view:" + userId + ":" + boardId}, 0))`);
        if (input.isLastActive) {
          await tx
            .update(userBoardViewConfigs)
            .set({ isLastActive: false })
            .where(
              and(
                eq(userBoardViewConfigs.boardId, boardId),
                eq(userBoardViewConfigs.userId, userId),
              ),
            );
        }

        const [row] = await tx
          .insert(userBoardViewConfigs)
          .values({
            id: randomUUID(),
            userId,
            boardId,
            viewTypeId,
            settings: input.settings,
            isLastActive: input.isLastActive ?? false,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              userBoardViewConfigs.userId,
              userBoardViewConfigs.boardId,
              userBoardViewConfigs.viewTypeId,
            ],
            set: {
              settings: sql`${userBoardViewConfigs.settings} || ${JSON.stringify(input.settings)}::jsonb`,
              isLastActive: input.isLastActive !== undefined
                ? input.isLastActive
                : sql`${userBoardViewConfigs.isLastActive}`,
              updatedAt: new Date(),
            },
          })
          .returning();

        return {
          id: row.id,
          userId: row.userId,
          boardId: row.boardId,
          viewTypeId: row.viewTypeId,
          settings: (row.settings ?? {}) as ViewConfigSettings,
          isLastActive: row.isLastActive,
          updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
        };
      });
    },

    async delete(boardId: string, userId: string, viewTypeId: string): Promise<boolean> {
      const result = await db
        .delete(userBoardViewConfigs)
        .where(
          and(
            eq(userBoardViewConfigs.boardId, boardId),
            eq(userBoardViewConfigs.userId, userId),
            eq(userBoardViewConfigs.viewTypeId, viewTypeId),
          ),
        )
        .returning({ id: userBoardViewConfigs.id });

      return result.length > 0;
    },
  };
}
