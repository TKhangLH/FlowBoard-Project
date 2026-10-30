import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '../db/db.js';
import { boards, boardMembers, type Board, type BoardMember } from '../db/schema.js';

export type { BoardRole } from '../authorization/contracts.js';

export type BoardWithRole = Board & { role: string };

export interface BoardRepository {
  findBoardByNameInWorkspace(workspaceId: string, name: string): Promise<Board | null>;
  createBoard(input: { workspaceId: string; name: string; description?: string | null }, userId: string): Promise<Board>;
  listBoardsByWorkspace(workspaceId: string, userId: string): Promise<BoardWithRole[]>;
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
        const [board] = await tx.insert(boards).values({
          workspaceId: input.workspaceId,
          name: input.name,
          description: input.description ?? null,
        }).returning();
        await tx.insert(boardMembers).values({
          boardId: board.id,
          userId,
          role: 'Admin',
        });
        return board;
      });
    },

    async listBoardsByWorkspace(workspaceId, userId) {
      return db
        .select({
          id: boards.id,
          workspaceId: boards.workspaceId,
          name: boards.name,
          description: boards.description,
          createdAt: boards.createdAt,
          updatedAt: boards.updatedAt,
          role: boardMembers.role,
        })
        .from(boards)
        .innerJoin(boardMembers, eq(boardMembers.boardId, boards.id))
        .where(and(eq(boards.workspaceId, workspaceId), eq(boardMembers.userId, userId)))
        .orderBy(desc(boards.createdAt));
    },
  };
}

export type { Board, BoardMember };
