import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { BoardAuthorization, ListAction, ListRecord, ListRepository, ListTransaction } from '../src/repositories/list.repository.js';
import { createListService } from '../src/services/list.service.js';
import { listBoardParamsSchema, listParamsSchema, listWriteBodySchema, listDeleteBodySchema } from '../src/services/list.schema.js';

const boardId = randomUUID();
const otherBoard = randomUUID();
const actorId = randomUUID();
function row(title = 'Todo', position = 0, board: string = boardId): ListRecord {
  return { id: randomUUID(), boardId: board, title, position, createdAt: new Date(0), updatedAt: new Date(0) };
}

// Control-flow fixture only: no rollback, commit, PostgreSQL locks or isolation.
function fixture(seed: ListRecord[] = []) {
  const rows = [...seed];
  const tx = {
    lockBoard: vi.fn(async () => true),
    findList: vi.fn(async (board: string, id: string) => rows.find(r => r.boardId === board && r.id === id) ?? null),
    titleExists: vi.fn(async (board: string, title: string, exclude?: string) =>
      rows.some(r => r.boardId === board && r.title.trim() === title && r.id !== exclude)),
    getBoardListStats: vi.fn(async (board: string) => {
      const selected = rows.filter(r => r.boardId === board);
      return { count: selected.length, maxPosition: selected.length ? Math.max(...selected.map(r => r.position)) : null };
    }),
    createList: vi.fn(async (input: { boardId: string; title: string; position: number }) => {
      const created = row(input.title, input.position, input.boardId);
      rows.push(created);
      return created;
    }),
    updateTitle: vi.fn(async (board: string, id: string, title: string) => {
      const existing = rows.find(r => r.boardId === board && r.id === id)!;
      existing.title = title;
      return existing;
    }),
    countCards: vi.fn(async () => 0),
    deleteListAndCards: vi.fn(async () => {}),
    deleteEmptyList: vi.fn(async (_board: string, _id: string): Promise<'deleted' | 'not-empty'> => 'deleted'),
  } satisfies ListTransaction;
  const transactionCalls = vi.fn();
  const repository: ListRepository = { async transaction<T>(work: (context: ListTransaction) => Promise<T>): Promise<T> {
    transactionCalls();
    return work(tx);
  } };
  const permissions = new Set<ListAction>(['list.create', 'list.update', 'list.delete']);
  const authorization = { assertPermission: vi.fn(async (_tx: ListTransaction, input: { actorId: string; boardId: string; action: ListAction }) => {
    if (input.actorId !== actorId || input.boardId !== boardId || !permissions.has(input.action)) {
      throw Object.assign(new Error('Forbidden'), { status: 403 });
    }
  }) } satisfies BoardAuthorization;
  return { rows, tx, repository, transactionCalls, authorization, permissions, service: createListService(repository, authorization) };
}
function noWrites(f: ReturnType<typeof fixture>) {
  expect(f.tx.createList).not.toHaveBeenCalled();
  expect(f.tx.updateTitle).not.toHaveBeenCalled();
  expect(f.tx.deleteListAndCards).not.toHaveBeenCalled();
  expect(f.tx.deleteEmptyList).not.toHaveBeenCalled();
}

describe('List validation', () => {
  it.each(['', '   ', '\t\n', 'x'.repeat(256), null, 12])('rejects invalid title %j', async title => {
    expect(listWriteBodySchema.safeParse({ title }).success).toBe(false);
    const f = fixture();
    await expect(f.service.create(actorId, { boardId, title })).rejects.toMatchObject({ status: 400 });
    await expect(f.service.update(actorId, { boardId, listId: randomUUID(), title })).rejects.toMatchObject({ status: 400 });
    expect(f.transactionCalls).not.toHaveBeenCalled();
    noWrites(f);
  });
  it('trims before applying the length limit and rejects extra fields', () => {
    expect(listWriteBodySchema.parse({ title: ` ${'x'.repeat(255)} ` }).title).toHaveLength(255);
    expect(listWriteBodySchema.safeParse({ title: 'Todo', position: 3 }).success).toBe(false);
    expect(listWriteBodySchema.safeParse({}).success).toBe(false);
    expect(listBoardParamsSchema.safeParse({ boardId: 'bad' }).success).toBe(false);
    expect(listParamsSchema.safeParse({ boardId, listId: 'bad' }).success).toBe(false);
    expect(listDeleteBodySchema.parse({})).toEqual({ confirmDeleteCards: false });
    expect(listDeleteBodySchema.safeParse({ confirmDeleteCards: 'false' }).success).toBe(false);
    expect(listDeleteBodySchema.safeParse({ force: true }).success).toBe(false);
  });
  it('validates service callers without HTTP and rejects missing identity', async () => {
    const f = fixture();
    await expect(f.service.create(null, { boardId, title: 'Todo' })).rejects.toMatchObject({ status: 401 });
    await expect(f.service.create(actorId, { boardId: 'bad', title: 'Todo' })).rejects.toMatchObject({ status: 400 });
    await expect(f.service.create(actorId, { boardId, title: 'Todo', role: 'ADMIN' })).rejects.toMatchObject({ status: 400 });
    await expect(f.service.delete(actorId, { boardId, listId: randomUUID(), confirmDeleteCards: 'true' })).rejects.toMatchObject({ status: 400 });
    expect(f.transactionCalls).not.toHaveBeenCalled();
    noWrites(f);
  });
});

describe('List service failure propagation (control flow only)', () => {
  const operations = ['create', 'update', 'delete'] as const;
  type Operation = typeof operations[number];
  function inputFor(operation: Operation, listId: string) {
    return operation === 'create' ? { boardId, title: 'Next' }
      : operation === 'update' ? { boardId, listId, title: 'Next' } : { boardId, listId };
  }

  for (const operation of ['update', 'delete'] as const) {
    it.each([undefined, null])(`rejects missing actor %s on ${operation} before any dependency call`, async missingActor => {
      const existing = row();
      const f = fixture([existing]);
      await expect(f.service[operation](missingActor, inputFor(operation, existing.id)))
        .rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
      expect(f.transactionCalls).not.toHaveBeenCalled();
      expect(f.authorization.assertPermission).not.toHaveBeenCalled();
      for (const method of Object.values(f.tx)) expect(method).not.toHaveBeenCalled();
    });
  }

  it.each(operations)('propagates the original authorization error on %s without repository operations', async operation => {
    const existing = row();
    const f = fixture([existing]);
    const failure = new Error('Authorization unavailable');
    f.authorization.assertPermission.mockRejectedValue(failure);
    await expect(f.service[operation](actorId, inputFor(operation, existing.id))).rejects.toBe(failure);
    expect(f.transactionCalls).toHaveBeenCalledTimes(1);
    expect(f.authorization.assertPermission).toHaveBeenCalledExactlyOnceWith(f.tx, {
      actorId, boardId, action: `list.${operation}`,
    });
    for (const method of Object.values(f.tx)) expect(method).not.toHaveBeenCalled();
  });

  const readPaths = {
    create: ['lockBoard', 'titleExists', 'getBoardListStats'],
    update: ['lockBoard', 'findList', 'titleExists'],
    delete: ['lockBoard', 'findList', 'countCards'],
  } as const;
  for (const operation of operations) {
    it.each(readPaths[operation])(`propagates ${operation} repository failure at %s and stops subsequent calls`, async failedStep => {
      const existing = row();
      const f = fixture([existing]);
      const failure = new Error(`Repository unavailable: ${failedStep}`);
      f.tx[failedStep].mockRejectedValue(failure);
      await expect(f.service[operation](actorId, inputFor(operation, existing.id))).rejects.toBe(failure);
      expect(f.tx[failedStep]).toHaveBeenCalledTimes(1);
      const path: readonly string[] = readPaths[operation];
      const reached = new Set(path.slice(0, path.indexOf(failedStep) + 1));
      for (const [name, method] of Object.entries(f.tx)) {
        if (reached.has(name)) expect(method).toHaveBeenCalledTimes(1);
        else expect(method).not.toHaveBeenCalled();
      }
      noWrites(f);
    });
  }

  const writeMethods = { create: 'createList', update: 'updateTitle', delete: 'deleteEmptyList' } as const;
  it.each(operations)('rejects with the original write error on %s instead of returning success', async operation => {
    const existing = row();
    const f = fixture([existing]);
    const failure = new Error('Write rejected');
    const writeMethod = writeMethods[operation];
    f.tx[writeMethod].mockRejectedValue(failure);
    await expect(f.service[operation](actorId, inputFor(operation, existing.id))).rejects.toBe(failure);
    expect(f.tx[writeMethod]).toHaveBeenCalledTimes(1);
    for (const method of Object.values(writeMethods)) {
      if (method !== writeMethod) expect(f.tx[method]).not.toHaveBeenCalled();
    }
  });

  it.each(operations)('propagates transaction rejection before the %s callback runs', async operation => {
    const existing = row();
    const f = fixture([existing]);
    const failure = new Error('Transaction unavailable');
    const transactionCalls = vi.fn();
    const repository: ListRepository = { async transaction() {
      transactionCalls();
      throw failure;
    } };
    const service = createListService(repository, f.authorization);
    await expect(service[operation](actorId, inputFor(operation, existing.id))).rejects.toBe(failure);
    expect(transactionCalls).toHaveBeenCalledTimes(1);
    expect(f.authorization.assertPermission).not.toHaveBeenCalled();
    for (const method of Object.values(f.tx)) expect(method).not.toHaveBeenCalled();
  });

  it.each(operations)('does not return the %s callback result if the transaction promise rejects afterwards', async operation => {
    const existing = row();
    const f = fixture([existing]);
    const failure = new Error('Transaction completion rejected');
    const callbackCompleted = vi.fn();
    // Deliberately no rollback simulation: fixture mutations may remain.
    // This checks only that service awaits the transaction's final outcome.
    const repository: ListRepository = { async transaction<T>(work: (tx: ListTransaction) => Promise<T>): Promise<T> {
      const result = await work(f.tx);
      callbackCompleted(result);
      throw failure;
    } };
    const service = createListService(repository, f.authorization);
    await expect(service[operation](actorId, inputFor(operation, existing.id))).rejects.toBe(failure);
    expect(callbackCompleted).toHaveBeenCalledTimes(1);
    expect(f.tx[writeMethods[operation]]).toHaveBeenCalledTimes(1);
    for (const method of Object.values(writeMethods)) {
      if (method !== writeMethods[operation]) expect(f.tx[method]).not.toHaveBeenCalled();
    }
  });
});

describe('List service', () => {
  it('appends integer positions, ignores other Boards, and preserves position on rename', async () => {
    const f = fixture([row('Foreign', 99, otherBoard)]);
    const first = await f.service.create(actorId, { boardId, title: ' Todo ' });
    const second = await f.service.create(actorId, { boardId, title: 'Doing' });
    expect([first.position, second.position]).toEqual([0, 1]);
    expect(first.title).toBe('Todo');
    const renamed = await f.service.update(actorId, { boardId, listId: first.id, title: ' Backlog ' });
    expect(renamed).toMatchObject({ title: 'Backlog', position: 0 });
    expect(f.authorization.assertPermission).toHaveBeenCalledWith(f.tx, { actorId, boardId, action: 'list.update' });
  });
  it('uses max position rather than count across gaps', async () => {
    const f = fixture([row('First', 0), row('Last', 7)]);
    expect((await f.service.create(actorId, { boardId, title: 'Next' })).position).toBe(8);
  });
  it('rejects duplicate trimmed titles for creation and rename without writes', async () => {
    const existing = row();
    const target = row('Doing', 1);
    const f = fixture([existing, target]);
    await expect(f.service.create(actorId, { boardId, title: ' Todo ' })).rejects.toMatchObject({ code: 'LIST_TITLE_EXISTS' });
    await expect(f.service.update(actorId, { boardId, listId: target.id, title: ' Todo ' })).rejects.toMatchObject({ code: 'LIST_TITLE_EXISTS' });
    expect(target.title).toBe('Doing');
    noWrites(f);
  });
  it('allows case differences, identical names in other Boards and same-title rename', async () => {
    const existing = row();
    const f = fixture([existing, row('Other', 0, otherBoard)]);
    await f.service.create(actorId, { boardId, title: 'todo' });
    await f.service.create(actorId, { boardId, title: 'Other' });
    await expect(f.service.update(actorId, { boardId, listId: existing.id, title: ' Todo ' })).resolves.toMatchObject({ id: existing.id });
  });
  it('allows the 50th List and rejects the 51st without a write', async () => {
    const f = fixture(Array.from({ length: 49 }, (_, n) => row(`List ${n}`, n)));
    await f.service.create(actorId, { boardId, title: 'Fiftieth' });
    f.tx.createList.mockClear();
    await expect(f.service.create(actorId, { boardId, title: 'Overflow' })).rejects.toMatchObject({ code: 'LIST_LIMIT_REACHED' });
    noWrites(f);
  });
  it('rejects integer overflow without a write', async () => {
    const f = fixture([row('Last', 2147483647)]);
    await expect(f.service.create(actorId, { boardId, title: 'Overflow' })).rejects.toMatchObject({ code: 'LIST_POSITION_EXHAUSTED' });
    noWrites(f);
  });
  it.each(['create', 'update', 'delete'] as const)('checks Board authorization on direct %s calls', async operation => {
    const existing = row();
    const f = fixture([existing]);
    f.permissions.clear(); // Observer/nonmember fixture, no Workspace fallback.
    const input = operation === 'create' ? { boardId, title: 'Next' }
      : operation === 'update' ? { boardId, listId: existing.id, title: 'Next' } : { boardId, listId: existing.id };
    await expect(f.service[operation](actorId, input)).rejects.toMatchObject({ status: 403 });
    expect(f.authorization.assertPermission).toHaveBeenCalledExactlyOnceWith(f.tx, { actorId, boardId, action: `list.${operation}` });
    expect(f.tx.lockBoard).not.toHaveBeenCalled();
    noWrites(f);
  });
  it('does not grant an action based on permission for a different action', async () => {
    const f = fixture();
    f.permissions.delete('list.create');
    await expect(f.service.create(actorId, { boardId, title: 'Next' })).rejects.toMatchObject({ status: 403 });
    noWrites(f);
  });
  it('rejects inaccessible Boards and missing Boards', async () => {
    const f = fixture();
    await expect(f.service.create(actorId, { boardId: otherBoard, title: 'Next' })).rejects.toMatchObject({ status: 403 });
    f.tx.lockBoard.mockResolvedValue(false);
    await expect(f.service.create(actorId, { boardId, title: 'Next' })).rejects.toMatchObject({ code: 'BOARD_NOT_FOUND' });
    noWrites(f);
  });
  it.each(['update', 'delete'] as const)('rejects a List from the wrong Board on %s', async operation => {
    const foreign = row('Foreign', 0, otherBoard);
    const f = fixture([foreign]);
    const input = { boardId, listId: foreign.id, ...(operation === 'update' ? { title: 'Next' } : {}) };
    await expect(f.service[operation](actorId, input)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    // Defensive verification even if an adapter incorrectly returns an unscoped row.
    f.tx.findList.mockResolvedValue(foreign);
    await expect(f.service[operation](actorId, input)).rejects.toMatchObject({ code: 'LIST_NOT_FOUND' });
    noWrites(f);
  });
  it('deletes an empty List with scoped IDs after permission check', async () => {
    const existing = row();
    const f = fixture([existing]);
    await expect(f.service.delete(actorId, { boardId, listId: existing.id })).resolves.toBeUndefined();
    expect(f.tx.deleteEmptyList).toHaveBeenCalledExactlyOnceWith(boardId, existing.id);
    expect(f.authorization.assertPermission).toHaveBeenCalledWith(f.tx, { actorId, boardId, action: 'list.delete' });
  });
  it('requires explicit confirmation before deleting a nonempty List', async () => {
    const existing = row();
    const f = fixture([existing]);
    f.tx.countCards.mockResolvedValue(2);
    await expect(f.service.delete(actorId, { boardId, listId: existing.id })).rejects.toMatchObject({
      status: 409,
      code: 'LIST_NOT_EMPTY',
      details: { cardCount: 2 },
    });
    noWrites(f);
  });
  it('deletes a nonempty List and cascades its Cards only after confirmation', async () => {
    const existing = row();
    const f = fixture([existing]);
    f.tx.countCards.mockResolvedValue(2);
    await expect(f.service.delete(actorId, { boardId, listId: existing.id, confirmDeleteCards: true })).resolves.toBeUndefined();
    expect(f.tx.deleteListAndCards).toHaveBeenCalledExactlyOnceWith(boardId, existing.id);
    expect(f.tx.deleteEmptyList).not.toHaveBeenCalled();
  });
  it('defaults confirmation to false and returns Card count', async () => {
    const existing = row();
    const f = fixture([existing]);
    f.tx.countCards.mockResolvedValue(3);
    await expect(f.service.delete(actorId, { boardId, listId: existing.id })).rejects.toMatchObject({ code: 'LIST_NOT_EMPTY', details: { cardCount: 3 } });
    noWrites(f);
  });
  it('propagates a cascade repository failure without reporting deletion success', async () => {
    const existing = row();
    const f = fixture([existing]);
    f.tx.deleteListAndCards.mockRejectedValue(new Error('database delete failed'));
    await expect(f.service.delete(actorId, { boardId, listId: existing.id, confirmDeleteCards: true })).rejects.toThrow('database delete failed');
  });
  it('propagates authorization failure without accessing List data', async () => {
    const f = fixture();
    f.authorization.assertPermission.mockRejectedValue(new Error('Authorization unavailable'));
    await expect(f.service.create(actorId, { boardId, title: 'Next' })).rejects.toThrow('Authorization unavailable');
    expect(f.tx.titleExists).not.toHaveBeenCalled();
    noWrites(f);
  });
});
