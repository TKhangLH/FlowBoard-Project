import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../db/db.js';
import { boards, boardMembers, users, type Board, type BoardMember } from '../db/schema.js';

export type { BoardRole } from '../authorization/contracts.js';

export type BoardWithRole = Board & { role: string };

export interface BoardRepository {
  findBoardByNameInWorkspace(workspaceId: string, name: string): Promise<Board | null>;
  createBoard(input: { workspaceId: string; name: string; description?: string | null }, userId: string): Promise<Board>;
  listBoardsByWorkspace(
    workspaceId: string,
    userId: string,
    options?: { archived?: boolean },
  ): Promise<BoardWithRole[]>;
  findBoardById?(boardId: string): Promise<Board | null>;
  findUserBoardRole?(boardId: string, userId: string): Promise<string | null>;
  findActorName?(userId: string): Promise<string | null>;
  setBoardArchived?(boardId: string, isArchived: boolean): Promise<Board | null>;
  deleteBoard?(boardId: string): Promise<boolean>;
}

export function createBoardRepository(db: Database): BoardRepository {
  return {
    async findBoardByNameInWorkspace(workspaceId, name) {
      const [row] = await db
        .select()
        .from(boards)
        .where(and(eq(boards.workspaceId, workspaceId), eq(boards.name, name)));
      return row ?? null;
    },

    async createBoard(input, userId) {
      return db.transaction(async tx => {
        const [board] = await tx
          .insert(boards)
          .values({
            workspaceId: input.workspaceId,
            name: input.name,
            description: input.description ?? null,
          })
          .returning({
            id: boards.id,
            workspaceId: boards.workspaceId,
            name: boards.name,
            description: boards.description,
            createdAt: boards.createdAt,
            updatedAt: boards.updatedAt,
          });
        await tx.insert(boardMembers).values({
          boardId: board.id,
          userId,
          role: 'Admin',
        });
        return { ...board, isArchived: false };
      });
    },

    async listBoardsByWorkspace(workspaceId, userId, options) {
      const archived = options?.archived ?? false;
      return db
        .select({
          id: boards.id,
          workspaceId: boards.workspaceId,
          name: boards.name,
          description: boards.description,
          isArchived: boards.isArchived,
          createdAt: boards.createdAt,
          updatedAt: boards.updatedAt,
          role: boardMembers.role,
        })
        .from(boards)
        .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
        .where(
          and(
            eq(boards.workspaceId, workspaceId),
            eq(boardMembers.userId, userId),
            eq(boards.isArchived, archived),
          ),
        )
        .orderBy(desc(boards.createdAt));
    },

    async findBoardById(boardId) {
      const [row] = await db.select().from(boards).where(eq(boards.id, boardId));
      return row ?? null;
    },

    async findUserBoardRole(boardId, userId) {
      const [row] = await db
        .select({ role: boardMembers.role })
        .from(boardMembers)
        .where(and(eq(boardMembers.boardId, boardId), eq(boardMembers.userId, userId)));
      return row?.role ?? null;
    },

    async findActorName(userId) {
      const [row] = await db
        .select({ fullName: users.fullName })
        .from(users)
        .where(eq(users.id, userId));
      return row?.fullName ?? null;
    },

    async setBoardArchived(boardId, isArchived) {
      const [updated] = await db
        .update(boards)
        .set({ isArchived, updatedAt: new Date() })
        .where(eq(boards.id, boardId))
        .returning();
      return updated ?? null;
    },

    async deleteBoard(boardId) {
      const deleted = await db
        .delete(boards)
        .where(eq(boards.id, boardId))
        .returning({ id: boards.id });
      return deleted.length > 0;
    },
  };
}

export type { Board, BoardMember };
