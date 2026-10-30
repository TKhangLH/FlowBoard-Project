import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { Board } from '../../src/db/schema.js';
import type { BoardRepository } from '../../src/boards/board.repository.js';
import type { WorkspaceRepository } from '../../src/repository.js';

export class FakeBoardRepository implements BoardRepository {
  boards = new Map<string, Board>();
  members = new Map<string, Set<string>>();
  memberRoles = new Map<string, Map<string, string>>();
  failCreate = false;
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
      createdAt: new Date('2026-10-27T00:00:00Z'),
      updatedAt: new Date('2026-10-27T00:00:00Z'),
    };
    this.boards.set(board.id, board);
    if (!this.members.has(board.id)) this.members.set(board.id, new Set());
    this.members.get(board.id)!.add(userId);
    this.memberRoles.set(board.id, new Map([[userId, 'Admin']]));
    return board;
  }

  async listBoardsByWorkspace(workspaceId: string, userId: string): Promise<(Board & { role: string })[]> {
    return [...this.boards.values()]
      .filter(board => board.workspaceId === workspaceId && this.members.get(board.id)?.has(userId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(board => {
        const role = this.memberRoles.get(board.id)?.get(userId);
        if (!role) throw new Error(`Missing fixture role for Board ${board.id}.`);
        return { ...board, role };
      });
  }
}

export function makeWorkspaceRepo(role: string | null = 'MEMBER'): WorkspaceRepository {
  return {
    getMemberRole: vi.fn(async (): Promise<string | null> => role),
  } as unknown as WorkspaceRepository;
}