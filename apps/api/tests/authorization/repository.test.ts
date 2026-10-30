import { describe, expect, it } from 'vitest';
import type { DbClient } from '../../src/authorization/repository.js';
import { createDbBoardReaders } from '../../src/authorization/repository.js';

function makeDb(answers: {
  membership?: { user_id: string; board_id: string; role: string } | null;
  list?: { id: string; board_id: string } | null;
  card?: { id: string; list_id: string } | null;
} = {}): DbClient {
  return {
    async query(sql, params) {
      const s = String(sql);
      const p = params ?? [];
      if (s.includes('board_members')) {
        const m = answers.membership;
        if (m && p[0] === m.user_id && p[1] === m.board_id) return { rows: [m] };
        return { rows: [] };
      }
      if (s.includes('FROM lists')) return { rows: answers.list ? [answers.list] : [] };
      if (s.includes('FROM cards')) return { rows: answers.card ? [answers.card] : [] };
      return { rows: [] };
    },
  };
}

describe('repository DB thuc (DbClient gia, khong can PostgreSQL song)', () => {
  it('findRole tra membership hop le cua dung user va Board', async () => {
    const db = makeDb({ membership: { user_id: 'user-1', board_id: 'board-a', role: 'Admin' } });
    const { roles } = createDbBoardReaders(db);
    const membership = await roles.findRole({ userId: 'user-1', boardId: 'board-a' });
    expect(membership).toEqual({ userId: 'user-1', boardId: 'board-a', role: 'Admin' });
  });

  it('findRole tra null khi khong co membership', async () => {
    const db = makeDb({ membership: null });
    const { roles } = createDbBoardReaders(db);
    expect(await roles.findRole({ userId: 'user-1', boardId: 'board-a' })).toBeNull();
  });

  it('findRole tra null khi role ngoai Admin/Member/Observer', async () => {
    const db = makeDb({ membership: { user_id: 'user-1', board_id: 'board-a', role: 'Owner' } });
    const { roles } = createDbBoardReaders(db);
    expect(await roles.findRole({ userId: 'user-1', boardId: 'board-a' })).toBeNull();
  });

  it('findRole tra null khi sai Board (khong co hang khop)', async () => {
    const db = makeDb({ membership: { user_id: 'user-1', board_id: 'board-a', role: 'Admin' } });
    const { roles } = createDbBoardReaders(db);
    expect(await roles.findRole({ userId: 'user-1', boardId: 'board-b' })).toBeNull();
  });

  it('findList giai quyet List ve boardId', async () => {
    const db = makeDb({ list: { id: 'list-a', board_id: 'board-a' } });
    const { resources } = createDbBoardReaders(db);
    expect(await resources.findList('list-a')).toEqual({ id: 'list-a', boardId: 'board-a' });
  });

  it('findList tra null khi List khong ton tai', async () => {
    const db = makeDb({ list: null });
    const { resources } = createDbBoardReaders(db);
    expect(await resources.findList('list-missing')).toBeNull();
  });

  it('findCard giai quyet Card ve listId', async () => {
    const db = makeDb({ card: { id: 'card-a', list_id: 'list-a' } });
    const { resources } = createDbBoardReaders(db);
    expect(await resources.findCard('card-a')).toEqual({ id: 'card-a', listId: 'list-a' });
  });

  it('findCard tra null khi Card khong ton tai', async () => {
    const db = makeDb({ card: null });
    const { resources } = createDbBoardReaders(db);
    expect(await resources.findCard('card-missing')).toBeNull();
  });
});
