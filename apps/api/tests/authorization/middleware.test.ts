import { describe, expect, it } from 'vitest';
import { createBoardAuthorization } from '../../src/authorization/service.js';
import { createDbBoardReaders } from '../../src/authorization/repository.js';

function makeDb(membership: { user_id: string; board_id: string; role: string } | null, listFound: boolean): { query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: unknown[] }> } {
  return {
    query: async (sql: string, params?: readonly unknown[]) => {
      const s = String(sql);
      if (s.includes('board_members')) {
        return { rows: membership ? [membership] : [] };
      }
      if (s.includes('FROM lists')) {
        return { rows: listFound ? [{ id: 'list-a', board_id: 'board-a' }] : [] };
      }
      return { rows: [] };
    },
  };
}

describe('middleware - role checks', () => {
  it('Admin add member: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u1', board_id: 'board-a', role: 'Admin' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u1' }, action: 'board.member.add', target: { kind: 'board', boardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u1', boardId: 'board-a', role: 'Admin' });
  });
  it('Admin remove member: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u1', board_id: 'board-a', role: 'Admin' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u1' }, action: 'board.member.remove', target: { kind: 'board', boardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u1', boardId: 'board-a', role: 'Admin' });
  });
  it('Member create list: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u2', board_id: 'board-a', role: 'Member' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u2' }, action: 'list.create', target: { kind: 'board', boardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u2', boardId: 'board-a', role: 'Member' });
  });
  it('Member delete list: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u2', board_id: 'board-a', role: 'Member' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u2' }, action: 'list.delete', target: { kind: 'list', listId: 'list-a', expectedBoardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u2', boardId: 'board-a', role: 'Member' });
  });
  it('Observer board.read: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u3', board_id: 'board-a', role: 'Observer' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u3' }, action: 'board.read', target: { kind: 'board', boardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u3', boardId: 'board-a', role: 'Observer' });
  });
  it('Observer list.read: 200', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u3', board_id: 'board-a', role: 'Observer' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u3' }, action: 'list.read', target: { kind: 'list', listId: 'list-a', expectedBoardId: 'board-a' } })).resolves.toMatchObject({ userId: 'u3', boardId: 'board-a', role: 'Observer' });
  });
  it('Member delete board: 403', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u2', board_id: 'board-a', role: 'Member' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u2' }, action: 'board.delete', target: { kind: 'board', boardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('middleware - deny cases', () => {
  it('Observer write action: 403', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u3', board_id: 'board-a', role: 'Observer' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u3' }, action: 'board.delete', target: { kind: 'board', boardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('No membership: 403', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb(null, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u9' }, action: 'board.read', target: { kind: 'board', boardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('Invalid role Owner: 403', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u9', board_id: 'board-a', role: 'Owner' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u9' }, action: 'board.read', target: { kind: 'board', boardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 403 });
  });
  it('Missing actor: 401', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u1', board_id: 'board-a', role: 'Admin' }, true)));
    await expect(auth.assertAllowed({ actor: null as never, action: 'board.read', target: { kind: 'board', boardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 401 });
  });
  it('Wrong board for list: 403', async () => {
    const auth = createBoardAuthorization(createDbBoardReaders(makeDb({ user_id: 'u1', board_id: 'board-a', role: 'Admin' }, true)));
    await expect(auth.assertAllowed({ actor: { userId: 'u1' }, action: 'list.update', target: { kind: 'list', listId: 'list-b', expectedBoardId: 'board-a' } })).rejects.toMatchObject({ statusCode: 403 });
  });
});
