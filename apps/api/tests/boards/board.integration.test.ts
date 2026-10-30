import Fastify from 'fastify';
import type { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import { createBoardRepository } from '../../src/boards/board.repository.js';
import { createDbBoardReaders } from '../../src/authorization/repository.js';
import { createBoardAuthorization } from '../../src/authorization/service.js';
import { boards, boardMembers, users, workspaces } from '../../src/db/schema.js';
import { boardRoutes } from '../../src/routes/board.routes.js';
import { FakeBoardRepository, makeWorkspaceRepo } from './fakes.js';

// Exercise generated SQL and the real reader/guard without opening a connection.
function databaseFixture(failMembership = false) {
  const statements: { text: string; params: readonly unknown[] }[] = [];
  let membership: { board_id: string; user_id: string; role: string } | null = null;
  const client = {
    async query(input: string | { text: string }, params: readonly unknown[] = []) {
      const text = typeof input === 'string' ? input : input.text;
      statements.push({ text, params });
      if (text.startsWith('insert into "boards"')) {
        expect(text).toContain('"workspace_id"');
        expect(text).not.toContain('created_by');
        expect(params).toEqual(['workspace-a', 'Board A', null]);
        return { rows: [['board-a', 'workspace-a', 'Board A', null,
          '2026-10-30T00:00:00Z', '2026-10-30T00:00:00Z']] };
      }
      if (text.startsWith('insert into "board_members"')) {
        if (failMembership) throw new Error('Synthetic membership failure');
        expect(params).toEqual(['board-a', 'user-a', 'Admin']);
        membership = { board_id: String(params[0]), user_id: String(params[1]), role: String(params[2]) };
      }
      if (text.includes('FROM board_members')) {
        expect(text).toContain('WHERE user_id = $1 AND board_id = $2');
        return { rows: membership && params[0] === membership.user_id && params[1] === membership.board_id ? [membership] : [] };
      }
      return { rows: [] };
    },
  };
  return { db: drizzle({ client: client as unknown as Pool }), client, statements };
}

describe('Board–Workspace schema and membership integration (no PostgreSQL)', () => {
  it('keeps required Workspace and User foreign keys plus composite membership identity', () => {
    expect(boards.workspaceId.name).toBe('workspace_id');
    expect(boards.workspaceId.notNull).toBe(true);
    expect(getTableConfig(boards).foreignKeys.some(fk => fk.reference().foreignTable === workspaces)).toBe(true);
    const membership = getTableConfig(boardMembers);
    expect(membership.foreignKeys.some(fk => fk.reference().foreignTable === users)).toBe(true);
    expect(membership.primaryKeys[0].columns.map(column => column.name)).toEqual(['board_id', 'user_id']);
  });

  it('creates Board and Admin membership in one transaction usable by the 009 reader/guard', async () => {
    const { db, client, statements } = databaseFixture();
    const board = await createBoardRepository(db).createBoard({ workspaceId: 'workspace-a', name: 'Board A' }, 'user-a');
    expect(board).toMatchObject({ id: 'board-a', workspaceId: 'workspace-a' });
    expect(statements[0].text).toBe('begin');
    expect(statements.at(-1)?.text).toBe('commit');
    const authorization = createBoardAuthorization(createDbBoardReaders(client));
    await expect(authorization.assertAllowed({ actor: { userId: 'user-a' }, action: 'board.delete',
      target: { kind: 'board', boardId: board.id } })).resolves.toMatchObject({ role: 'Admin' });
    await expect(authorization.assertAllowed({ actor: { userId: 'user-a' }, action: 'board.read',
      target: { kind: 'board', boardId: 'board-b' } })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rolls back when membership insertion fails', async () => {
    const { db, statements } = databaseFixture(true);
    await expect(createBoardRepository(db).createBoard({ workspaceId: 'workspace-a', name: 'Board A' }, 'user-a')).rejects.toThrow();
    expect(statements.at(-1)?.text).toBe('rollback');
    expect(statements.some(statement => statement.text === 'commit')).toBe(false);
  });

  it('waits for Workspace membership before parsing a create request or calling the repository', async () => {
    const app = Fastify();
    app.decorateRequest('userId', null);
    app.decorate('authenticate', async request => { request.userId = 'user-a'; });
    const repo = new FakeBoardRepository();
    const find = vi.spyOn(repo, 'findBoardByNameInWorkspace');
    app.register(boardRoutes, { repo, workspaceRepo: makeWorkspaceRepo(null) });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/workspaces/workspace-a/boards', payload: {} });
      expect(response.statusCode).toBe(403);
      expect(find).not.toHaveBeenCalled();
      expect(repo.createCallCount).toBe(0);
    } finally { await app.close(); }
  });
});
