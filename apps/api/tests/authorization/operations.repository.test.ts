import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createBoardOperationsRepository } from '../../src/authorization/operations.repository.js';
import { createBoardOperations, type Operation } from '../../src/authorization/operations.js';
import type { BoardTarget } from '../../src/authorization/contracts.js';
import { boards, boardMembers } from '../../src/db/schema.js';
import { lists, cards } from './list-card.schema.fixture.js';
import { getTableConfig } from 'drizzle-orm/pg-core';

const boardId = randomUUID(), userId = randomUUID(), memberId = randomUUID(), listId = randomUUID(), cardId = randomUUID();
/** Scripted transport only. These tests inspect real SQL and params, not a SQL engine. */
function transport(options: { missingBoard?: boolean; missingWrite?: boolean; failWrite?: boolean; role?: string } = {}) {
  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.startsWith('SELECT id, name FROM boards')) return { rows: options.missingBoard ? [] : [{ id: boardId, name: 'Board' }] };
    if (sql.trimStart().startsWith('SELECT user_id, board_id, role')) return { rows: [{ user_id: params[0], board_id: params[1], role: options.role ?? 'Admin' }] };
    if (sql.startsWith('SELECT id, board_id FROM lists')) return { rows: [{ id: listId, board_id: boardId }] };
    if (sql.startsWith('SELECT id, list_id FROM cards')) return { rows: [{ id: cardId, list_id: listId }] };
    if (sql.startsWith('SELECT id FROM users')) return { rows: [{ id: memberId }] };
    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) {
      if (options.failWrite) throw new Error('Synthetic transport failure');
      return { rows: options.missingWrite ? [] : [{ id: 'persisted', role: 'Member' }] };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const repository = createBoardOperationsRepository({ connect } as unknown as Pick<Pool, 'connect'>);
  return { query, release, connect, repository, service: createBoardOperations(repository) };
}
const board: BoardTarget = { kind: 'board', boardId };
const list: BoardTarget = { kind: 'list', listId, expectedBoardId: boardId };
const card: BoardTarget = { kind: 'card', cardId, expectedBoardId: boardId };
const hostile = "Title'); DELETE FROM boards; --";
const cases: { operation: Operation; target: BoardTarget; sql: string; params: unknown[] }[] = [
  { operation: { type: 'deleteBoard', data: {} }, target: board, sql: 'DELETE FROM boards WHERE id = $1', params: [boardId] },
  { operation: { type: 'addMember', data: { userId: memberId, role: 'Member' } }, target: board, sql: 'INSERT INTO board_members', params: [boardId, memberId, 'Member'] },
  { operation: { type: 'changeRole', data: { userId: memberId, role: 'Observer' } }, target: board, sql: 'UPDATE board_members SET role = $3 WHERE board_id = $1 AND user_id = $2', params: [boardId, memberId, 'Observer'] },
  { operation: { type: 'removeMember', data: { userId: memberId } }, target: board, sql: 'DELETE FROM board_members WHERE board_id = $1 AND user_id = $2', params: [boardId, memberId] },
  { operation: { type: 'createList', data: { name: hostile } }, target: board, sql: 'INSERT INTO lists', params: [expect.any(String), boardId, hostile] },
  { operation: { type: 'updateList', data: { name: hostile } }, target: list, sql: 'UPDATE lists SET title = $3 WHERE id = $1 AND board_id = $2', params: [listId, boardId, hostile] },
  { operation: { type: 'deleteList', data: {} }, target: list, sql: 'DELETE FROM lists WHERE id = $1 AND board_id = $2', params: [listId, boardId] },
  { operation: { type: 'createCard', data: { name: hostile } }, target: list, sql: 'INSERT INTO cards (id, list_id, title) SELECT $1, id, $3 FROM lists WHERE id = $2 AND board_id = $4', params: [expect.any(String), listId, hostile, boardId] },
  { operation: { type: 'updateCard', data: { description: hostile } }, target: card, sql: 'UPDATE cards SET description = $3 WHERE id = $1 AND list_id IN (SELECT id FROM lists WHERE board_id = $2)', params: [cardId, boardId, hostile] },
  { operation: { type: 'deleteCard', data: {} }, target: card, sql: 'DELETE FROM cards WHERE id = $1 AND list_id IN (SELECT id FROM lists WHERE board_id = $2)', params: [cardId, boardId] },
];
describe('production operations repository over scripted pg client (no PostgreSQL)', () => {
  it('reuses Board 008 and the existing membership; children have cascade FKs', () => {
    expect(getTableConfig(boardMembers).name).toBe('board_members');
    expect(getTableConfig(lists).foreignKeys[0].reference().foreignTable).toBe(boards);
    expect(getTableConfig(cards).foreignKeys[0].reference().foreignTable).toBe(lists);
    expect(getTableConfig(lists).foreignKeys[0].onDelete).toBe('cascade');
    expect(getTableConfig(cards).foreignKeys[0].onDelete).toBe('cascade');
    expect(cards.description.name).toBe('description');
  });
  it.each(cases)('$operation.type writes scoped, parameterized SQL after locking and authorizing', async ({ operation, target, sql, params }) => {
    const db = transport();
    await expect(db.service.run({ actor: { userId }, boardId, target, operation })).resolves.toMatchObject({ id: 'persisted' });
    const calls = db.query.mock.calls;
    expect(calls[0][0]).toBe('BEGIN');
    expect(calls[1]).toEqual(['SELECT id, name FROM boards WHERE id = $1 FOR UPDATE', [boardId]]);
    const writeIndex = calls.findIndex(([text]) => /^(INSERT|UPDATE|DELETE)/.test(text));
    const permissionIndex = calls.findIndex(([text, values]) => text.includes('FROM board_members') && values?.[0] === userId);
    expect(permissionIndex).toBeGreaterThan(1); expect(writeIndex).toBeGreaterThan(permissionIndex);
    expect(calls[writeIndex][0]).toContain(sql); expect(calls[writeIndex][0]).toContain('RETURNING');
    expect(calls[writeIndex][0]).not.toContain(hostile); expect(calls[writeIndex][1]).toEqual(params);
    expect(calls.at(-1)?.[0]).toBe('COMMIT'); expect(db.release).toHaveBeenCalledOnce();
    if (operation.type === 'addMember') expect(calls[writeIndex][0]).toContain('DO NOTHING');
  });
  it('reads actual Board data without a fake write', async () => {
    const db = transport();
    await expect(db.service.run({ actor: { userId }, boardId, target: board, operation: { type: 'readBoard', data: {} } })).resolves.toEqual({ id: boardId, name: 'Board' });
    expect(db.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE|DELETE)/.test(sql))).toBe(false);
  });
  it.each([false, true])('rolls back and releases on missing write result or transport failure (%s)', async failWrite => {
    const db = transport({ failWrite, missingWrite: !failWrite });
    const result = db.service.run({ actor: { userId }, boardId, target: board, operation: { type: 'deleteBoard', data: {} } });
    if (failWrite) await expect(result).rejects.toThrow('Synthetic transport failure');
    else await expect(result).rejects.toMatchObject({ statusCode: 404 });
    expect(db.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
    expect(db.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
    expect(db.release).toHaveBeenCalledOnce();
  });
  it('returns 409 for duplicate membership instead of updating its role', async () => {
    const db = transport({ missingWrite: true });
    await expect(db.service.run({ actor: { userId }, boardId, target: board,
      operation: { type: 'addMember', data: { userId: memberId, role: 'Admin' } } })).rejects.toMatchObject({ statusCode: 409 });
    expect(db.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
  });
  it('does not read roles or write after a missing Board', async () => {
    const db = transport({ missingBoard: true });
    await expect(db.service.run({ actor: { userId }, boardId, target: board,
      operation: { type: 'deleteBoard', data: {} } })).rejects.toMatchObject({ statusCode: 404 });
    expect(db.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'SELECT id, name FROM boards WHERE id = $1 FOR UPDATE', 'ROLLBACK']);
  });
  it('does not write or commit when the live membership is Observer', async () => {
    const db = transport({ role: 'Observer' });
    await expect(db.service.run({ actor: { userId }, boardId, target: board,
      operation: { type: 'createList', data: { name: 'Denied' } } })).rejects.toMatchObject({ statusCode: 403 });
    expect(db.query.mock.calls.some(([sql]) => /^(INSERT|UPDATE|DELETE)/.test(sql))).toBe(false);
    expect(db.query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
  });
  it('normalizes nonexistent opaque IDs to 404 without issuing UUID-cast queries', async () => {
    const db = transport();
    await expect(db.service.run({ actor: { userId }, boardId: 'non-existent-board-id', target: { kind: 'board', boardId: 'non-existent-board-id' },
      operation: { type: 'deleteBoard', data: {} } })).rejects.toMatchObject({ statusCode: 404 });
    expect(db.connect).not.toHaveBeenCalled();
    for (const target of [{ kind: 'list', listId: 'non-existent-list-id' }, { kind: 'card', cardId: 'non-existent-card-id' }] as const) {
      await expect(db.service.run({ actor: { userId }, boardId, target,
        operation: target.kind === 'list' ? { type: 'updateList', data: { name: 'Updated' } } : { type: 'deleteCard', data: {} } })).rejects.toMatchObject({ statusCode: 404 });
    }
    expect(db.query.mock.calls.some(([, params]) => params?.some(value => String(value).startsWith('non-existent-')))).toBe(false);
    await expect(db.service.run({ actor: { userId }, boardId, target: board,
      operation: { type: 'changeRole', data: { userId: 'non-existent-user-id', role: 'Member' } } })).rejects.toMatchObject({ statusCode: 404 });
  });
});
