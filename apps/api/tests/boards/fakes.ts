import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { Board } from '../../src/db/schema.js';
import type { BoardRepository } from '../../src/boards/board.repository.js';
import type { WorkspaceRepository } from '../../src/repository.js';

export class FakeBoardRepository implements BoardRepository {
  boards = new Map<string, Board>();
  members = new Map<string, Set<string>>();
  memberRoles = new Map<string, Map<string, string>>();
  actorNames = new Map<string, string>();
  failCreate = false;
  failArchive = false;
  failDelete = false;
  createCallCount = 0;

  async findBoardByNameInWorkspace(workspaceId: string, name: string): Promise<Board | null> {
    return (
      [...this.boards.values()].find(board => board.workspaceId === workspaceId && board.name === name) ??
      null
    );
  }

  async createBoard(
    input: { workspaceId: string; name: string; description?: string | null },
    userId: string,
  ): Promise<Board> {
    this.createCallCount++;
    if (this.failCreate) throw new Error('Synthetic database write failure');
    const board: Board = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description ?? null,
      isArchived: false,
      createdAt: new Date('2026-10-27T00:00:00Z'),
      updatedAt: new Date('2026-10-27T00:00:00Z'),
    };
    this.boards.set(board.id, board);
    if (!this.members.has(board.id)) this.members.set(board.id, new Set());
    this.members.get(board.id)!.add(userId);
    this.memberRoles.set(board.id, new Map([[userId, 'Admin']]));
    return board;
  }

  async listBoardsByWorkspace(
    workspaceId: string,
    userId: string,
    options?: { archived?: boolean },
  ): Promise<(Board & { role: string })[]> {
    const wantArchived = options?.archived ?? false;
    return [...this.boards.values()]
      .filter(
        board =>
          board.workspaceId === workspaceId
          && this.members.get(board.id)?.has(userId)
          && (board.isArchived ?? false) === wantArchived,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(board => {
        const role = this.memberRoles.get(board.id)?.get(userId);
        if (!role) throw new Error(`Missing fixture role for Board ${board.id}.`);
        return { ...board, role };
      });
  }

  async findBoardById(boardId: string): Promise<Board | null> {
    return this.boards.get(boardId) ?? null;
  }

  async findUserBoardRole(boardId: string, userId: string): Promise<string | null> {
    return this.memberRoles.get(boardId)?.get(userId) ?? null;
  }

  async findActorName(userId: string): Promise<string | null> {
    return this.actorNames.get(userId) ?? null;
  }

  async setBoardArchived(boardId: string, isArchived: boolean): Promise<Board | null> {
    if (this.failArchive) throw new Error('Synthetic database write failure');
    const existing = this.boards.get(boardId);
    if (!existing) return null;
    const updated: Board = {
      ...existing,
      isArchived,
      updatedAt: new Date('2026-11-18T00:00:00Z'),
    };
    this.boards.set(boardId, updated);
    return updated;
  }

  async deleteBoard(boardId: string): Promise<boolean> {
    if (this.failDelete) throw new Error('Synthetic database delete failure');
    const existed = this.boards.delete(boardId);
    if (existed) {
      this.members.delete(boardId);
      this.memberRoles.delete(boardId);
    }
    return existed;
  }
}

export function makeWorkspaceRepo(role: string | null = 'MEMBER'): WorkspaceRepository {
  return {
    getMemberRole: vi.fn(async (): Promise<string | null> => role),
  } as unknown as WorkspaceRepository;
}
