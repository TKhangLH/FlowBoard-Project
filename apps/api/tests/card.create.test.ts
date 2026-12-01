import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { BoardRole } from '../src/authorization/contracts.js';
import { BoardAuthorizationError } from '../src/authorization/service.js';
import type { CardCreateRepository, CardCreateTransaction, CardKeyAllocator, CardRecord } from '../src/cards/card.contracts.js';
import { cardCreateBodySchema, cardCreateParamsSchema } from '../src/cards/card.schema.js';
import { createCardService } from '../src/cards/card.service.js';

const boardId = randomUUID();
const listId = randomUUID();
const actor = { userId: randomUUID() };
const input = { boardId, listId, title: '  Thiết kế giao diện Đăng nhập  ' };
const list: { id: string; boardId: string } = { id: listId, boardId };

// Scripted ports only: no SQL, rollback simulation, locks or fractional algorithm.
function fixture(role: BoardRole | null = 'Member') {
  const events: string[] = [];
  const tx = {
    roles: { findRole: vi.fn(async (selector: { userId: string; boardId: string }) => {
      events.push('role');
      return role === null ? null : { ...selector, role };
    }) },
    resources: {
      findList: vi.fn(async (_id: string): Promise<typeof list | null> => { events.push('list'); return list; }),
      findCard: vi.fn(async () => null),
    },
    lockBoard: vi.fn(async (_id: string) => { events.push('lock'); return true; }),
    getCardStats: vi.fn(async (_board: string, _list: string): Promise<{ count: number; lastKey: string | null }> => {
      events.push('stats'); return { count: 0, lastKey: null };
    }),
    insertCard: vi.fn(async (data: { boardId: string; listId: string; title: string; position: string }): Promise<CardRecord<string>> => {
      events.push('insert');
      return { id: randomUUID(), listId: data.listId, title: data.title, position: data.position,
        createdAt: new Date(0), updatedAt: new Date(0) };
    }),
  } satisfies CardCreateTransaction<string>;
  const beforeTransaction = vi.fn(async () => {});
  const afterTransaction = vi.fn(async () => {});
  const repository: CardCreateRepository<string> = {
    async transaction<T>(work: (context: CardCreateTransaction<string>) => Promise<T>): Promise<T> {
      await beforeTransaction();
      const result = await work(tx);
      await afterTransaction();
      return result;
    },
  };
  const allocator = {
    isValid: (value: unknown): value is string => typeof value === 'string' && value.length > 0,
    compare: vi.fn((left: string, right: string): number => left === right ? 0 : left > right ? 1 : -1),
    allocateAfter: vi.fn(async (_last: string | null) => 'scripted-next'),
  } satisfies CardKeyAllocator<string>;
  return { tx, repository, beforeTransaction, afterTransaction, allocator, events, service: createCardService(repository, allocator) };
}

describe('Card create contracts and Zod', () => {
  it.each([
    ['', 'Tiêu đề thẻ không được để trống'],
    [' \t\n ', 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng'],
    ['x'.repeat(256), 'Tiêu đề thẻ quá dài, tối đa 255 ký tự'],
  ])('rejects title with the Gherkin message: %j', async (title, message) => {
    const f = fixture();
    await expect(f.service.create(actor, { ...input, title })).rejects.toMatchObject({ statusCode: 400, message });
    expect(f.beforeTransaction).not.toHaveBeenCalled();
  });

  it.each([null, 1, {}, [], undefined])('rejects a non-string title %j', async title => {
    const f = fixture();
    await expect(f.service.create(actor, { ...input, title })).rejects.toMatchObject({ statusCode: 400 });
    expect(f.beforeTransaction).not.toHaveBeenCalled();
  });

  it('trims before the 255 UTF-16 code-unit limit', () => {
    expect(cardCreateBodySchema.parse({ title: ` ${'x'.repeat(255)} ` }).title).toHaveLength(255);
    expect(cardCreateBodySchema.parse({ title: '😀'.repeat(127) + 'x' }).title).toHaveLength(255);
    expect(cardCreateBodySchema.safeParse({ title: '😀'.repeat(128) }).success).toBe(false);
  });

  it.each(['role', 'actor', 'actorId', 'userId', 'position', 'name'])('rejects client field %s at the service boundary', async field => {
    const f = fixture();
    await expect(f.service.create(actor, { ...input, [field]: 'untrusted' })).rejects.toMatchObject({ statusCode: 400 });
    expect(f.beforeTransaction).not.toHaveBeenCalled();
  });

  it('keeps body and UUID selectors strict', async () => {
    for (const extra of ['boardId', 'listId', 'role', 'actor', 'position']) {
      expect(cardCreateBodySchema.safeParse({ title: 'ok', [extra]: boardId }).success).toBe(false);
    }
    expect(cardCreateBodySchema.safeParse({}).success).toBe(false);
    expect(cardCreateParamsSchema.safeParse({ boardId, listId, extra: true }).success).toBe(false);
    const f = fixture();
    for (const bad of [null, {}, { ...input, boardId: 'bad' }, { ...input, listId: 'bad' }]) {
      await expect(f.service.create(actor, bad)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(f.beforeTransaction).not.toHaveBeenCalled();
  });

  it.each([null, undefined, { userId: '' }, { userId: 'invalid' }, { ...actor, role: 'Admin' }])('rejects invalid backend actor %j', async identity => {
    const f = fixture();
    await expect(f.service.create(identity, input)).rejects.toMatchObject({ statusCode: 401 });
    expect(f.beforeTransaction).not.toHaveBeenCalled();
  });
});

describe('Card creation with the real 009 guard', () => {
  it.each(['Admin', 'Member'] as const)('allows %s, resolves ownership, locks then guards before append', async role => {
    const f = fixture(role);
    const result = await f.service.create(actor, input);
    expect(result).toMatchObject({ listId, title: input.title.trim(), position: 'scripted-next' });
    expect(f.events).toEqual(['list', 'lock', 'list', 'list', 'role', 'stats', 'insert']);
    expect(f.tx.lockBoard).toHaveBeenCalledWith(boardId);
    expect(f.tx.roles.findRole).toHaveBeenCalledWith({ userId: actor.userId, boardId });
    expect(f.tx.getCardStats).toHaveBeenCalledWith(boardId, listId);
    expect(f.allocator.allocateAfter).toHaveBeenCalledExactlyOnceWith(null);
    expect(f.tx.insertCard).toHaveBeenCalledWith({ ...input, title: input.title.trim(), position: 'scripted-next' });
    expect(f.tx.resources.findCard).not.toHaveBeenCalled();
  });

  it.each(['Observer', null] as const)('denies %j without stats, allocation or write', async role => {
    const f = fixture(role);
    await expect(f.service.create(actor, input)).rejects.toBeInstanceOf(BoardAuthorizationError);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 403 });
    expect(f.tx.getCardStats).not.toHaveBeenCalled();
    expect(f.allocator.allocateAfter).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('locks the backend Board and rejects a forged URL Board', async () => {
    const f = fixture();
    await expect(f.service.create(actor, { ...input, boardId: randomUUID() })).rejects.toMatchObject({ statusCode: 403 });
    expect(f.tx.lockBoard).toHaveBeenCalledWith(boardId);
    expect(f.tx.roles.findRole).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('normalizes UUID case before ownership and identity comparisons', async () => {
    const f = fixture();
    await f.service.create({ userId: actor.userId.toUpperCase() }, { ...input, boardId: boardId.toUpperCase(), listId: listId.toUpperCase() });
    expect(f.tx.roles.findRole).toHaveBeenCalledWith({ userId: actor.userId, boardId });
  });

  it('returns explicit 404 for a missing List before locking', async () => {
    const f = fixture();
    f.tx.resources.findList.mockResolvedValue(null);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 404, code: 'LIST_NOT_FOUND' });
    expect(f.tx.lockBoard).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('returns 404 if List disappears after the Board lock', async () => {
    const f = fixture();
    f.tx.resources.findList.mockResolvedValueOnce(list).mockResolvedValueOnce(null);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 404, code: 'LIST_NOT_FOUND' });
    expect(f.tx.roles.findRole).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('preserves guard 403 when its later ownership read is missing (009 dependency)', async () => {
    const f = fixture();
    f.tx.resources.findList.mockResolvedValueOnce(list).mockResolvedValueOnce(list).mockResolvedValueOnce(null);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 403 });
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('does not follow a List transferred to another Board after lock', async () => {
    const f = fixture();
    f.tx.resources.findList.mockResolvedValueOnce(list).mockResolvedValueOnce({ ...list, boardId: randomUUID() });
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 403 });
    expect(f.tx.lockBoard).toHaveBeenCalledTimes(1);
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('returns explicit 404 if the authoritative Board lock finds no Board', async () => {
    const f = fixture();
    f.tx.lockBoard.mockResolvedValue(false);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 404, code: 'BOARD_NOT_FOUND' });
    expect(f.tx.roles.findRole).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it.each([{ ...list, id: randomUUID() }, { ...list, boardId: 'bad' }])('fails closed on malformed backend resource %j', async resource => {
    const f = fixture();
    f.tx.resources.findList.mockResolvedValue(resource);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 503 });
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it('reads current membership again on every call', async () => {
    const f = fixture();
    await f.service.create(actor, input);
    f.tx.roles.findRole.mockResolvedValue({ ...actor, boardId, role: 'Observer' });
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 403 });
    expect(f.tx.insertCard).toHaveBeenCalledTimes(1);
  });
});

describe('Injected key allocation and limits, without a fractional algorithm', () => {
  it('passes the actual last key, uses the supplied next key, and permits duplicate titles', async () => {
    const f = fixture();
    f.tx.getCardStats.mockResolvedValue({ count: 499, lastKey: 'gap-tail' });
    f.allocator.allocateAfter.mockResolvedValue('provided-next');
    await f.service.create(actor, input);
    await f.service.create(actor, input);
    expect(f.allocator.allocateAfter).toHaveBeenCalledWith('gap-tail');
    expect(f.allocator.compare).toHaveBeenCalledWith('provided-next', 'gap-tail');
    expect(f.tx.insertCard).toHaveBeenCalledTimes(2);
    expect(f.tx.insertCard).toHaveBeenCalledWith({ ...input, title: input.title.trim(), position: 'provided-next' });
  });

  it.each([500, 501])('rejects count %i before allocation', async count => {
    const f = fixture();
    f.tx.getCardStats.mockResolvedValue({ count, lastKey: 'tail' });
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 409, code: 'CARD_LIMIT_REACHED', message: 'Danh sách đã đạt số lượng thẻ tối đa' });
    expect(f.allocator.allocateAfter).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it.each([
    { count: -1, lastKey: null }, { count: 0.5, lastKey: 'tail' },
    { count: NaN, lastKey: null }, { count: 0, lastKey: 'tail' },
    { count: 1, lastKey: null }, { count: 1, lastKey: '' },
  ])('rejects inconsistent stats %j', async stats => {
    const f = fixture();
    f.tx.getCardStats.mockResolvedValue(stats);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 503, code: 'CARD_ORDER_UNAVAILABLE' });
    expect(f.allocator.allocateAfter).not.toHaveBeenCalled();
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it.each(['', 'a', 'tail'])('rejects invalid/equal/earlier allocated key %j', async key => {
    const f = fixture();
    f.tx.getCardStats.mockResolvedValue({ count: 1, lastKey: 'tail' });
    f.allocator.allocateAfter.mockResolvedValue(key);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 503, code: 'CARD_ORDER_UNAVAILABLE' });
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it.each([null, undefined])('reserves sentinel %j even if allocator validation is faulty', async key => {
    const f = fixture();
    f.allocator.isValid = (_value: unknown): _value is string => true;
    f.allocator.allocateAfter.mockResolvedValue(key as unknown as string);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 503, code: 'CARD_ORDER_UNAVAILABLE' });
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });

  it.each([NaN, Infinity, 0, -1])('rejects unusable comparison %j', async comparison => {
    const f = fixture();
    f.tx.getCardStats.mockResolvedValue({ count: 1, lastKey: 'previous' });
    f.allocator.compare.mockReturnValue(comparison);
    await expect(f.service.create(actor, input)).rejects.toMatchObject({ statusCode: 503 });
    expect(f.tx.insertCard).not.toHaveBeenCalled();
  });
});

describe('Failure propagation, without claiming real rollback', () => {
  it.each(['initial-read', 'lock', 're-read', 'guard-resource', 'guard-role', 'stats', 'allocate', 'compare', 'insert', 'transaction-before', 'transaction-after'] as const)('does not report success on %s failure', async stage => {
    const f = fixture();
    const failure = new Error('synthetic failure');
    if (stage === 'initial-read') f.tx.resources.findList.mockRejectedValueOnce(failure);
    if (stage === 'lock') f.tx.lockBoard.mockRejectedValueOnce(failure);
    if (stage === 're-read') f.tx.resources.findList.mockResolvedValueOnce(list).mockRejectedValueOnce(failure);
    if (stage === 'guard-resource') f.tx.resources.findList.mockResolvedValueOnce(list).mockResolvedValueOnce(list).mockRejectedValueOnce(failure);
    if (stage === 'guard-role') f.tx.roles.findRole.mockRejectedValueOnce(failure);
    if (stage === 'stats') f.tx.getCardStats.mockRejectedValueOnce(failure);
    if (stage === 'allocate') f.allocator.allocateAfter.mockRejectedValueOnce(failure);
    if (stage === 'compare') {
      f.tx.getCardStats.mockResolvedValue({ count: 1, lastKey: 'previous' });
      f.allocator.compare.mockImplementation(() => { throw failure; });
    }
    if (stage === 'insert') f.tx.insertCard.mockRejectedValueOnce(failure);
    if (stage === 'transaction-before') f.beforeTransaction.mockRejectedValueOnce(failure);
    if (stage === 'transaction-after') f.afterTransaction.mockRejectedValueOnce(failure);
    const result = f.service.create(actor, input);
    if (stage.startsWith('guard-')) await expect(result).rejects.toMatchObject({ statusCode: 503 });
    else await expect(result).rejects.toBe(failure);
    if (stage !== 'insert' && stage !== 'transaction-after') expect(f.tx.insertCard).not.toHaveBeenCalled();
  });
});

it('passes a valid initial deadline to the same insert that creates the card', async () => {
  const f = fixture();
  const dueDate = '2027-02-01T10:00:00.000+07:00';
  await f.service.create(actor, { ...input, dueDate });
  expect(f.tx.insertCard).toHaveBeenCalledWith(expect.objectContaining({ dueDate: new Date(dueDate) }));
  expect(cardCreateBodySchema.safeParse({ title: input.title, dueDate: 'tomorrow' }).success).toBe(false);
});
