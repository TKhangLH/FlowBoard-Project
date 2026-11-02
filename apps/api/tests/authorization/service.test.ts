import { describe, expect, it, vi } from 'vitest';
import type { BoardAction, BoardPermissionRequest } from '../../src/authorization/contracts.js';
import { BOARD_ACTIONS, BOARD_ROLES } from '../../src/authorization/contracts.js';
import { canBoardAction } from '../../src/authorization/policy.js';
import { createBoardAuthorization } from '../../src/authorization/service.js';
import { fixtureReaders, targetFor } from './fixtures.js';

// Independent acceptance expectations, not copied from the policy's permission lists.
const expectedRoles = ['Admin', 'Member', 'Observer'] as const;
const expectedActions = [
  'board.read', 'board.delete', 'board.member.add', 'board.member.remove',
  'list.read', 'list.create', 'list.update', 'list.delete',
  'card.read', 'card.create', 'card.move', 'card.update', 'card.delete',
] as const;
const allowed: Record<typeof expectedRoles[number], readonly string[]> = {
  Admin: ['board.read', 'board.delete', 'board.member.add', 'board.member.remove', 'list.read', 'list.create',
    'list.update', 'list.delete', 'card.read', 'card.create', 'card.move', 'card.update', 'card.delete'],
  Member: ['board.read', 'list.read', 'card.read', 'list.create', 'list.update', 'list.delete', 'card.create', 'card.move', 'card.update', 'card.delete'],
  Observer: ['board.read', 'list.read', 'card.read'],
};
const cases = expectedRoles.flatMap(role => expectedActions.map(action => ({ role, action, permitted: allowed[role].includes(action) })));

describe('independent authorization inventory', () => {
  it('has exactly the 13 expected actions, without missing, extra or duplicate entries', () => {
    expect(expectedActions).toHaveLength(13);
    expect(new Set(expectedActions).size).toBe(13);
    expect(BOARD_ACTIONS).toHaveLength(13);
    expect(new Set(BOARD_ACTIONS).size).toBe(13);
    expect([...BOARD_ACTIONS].sort()).toEqual([...expectedActions].sort());
  });
  it('has exactly the 3 expected roles, without missing, extra or duplicate entries', () => {
    expect(expectedRoles).toHaveLength(3);
    expect(new Set(expectedRoles).size).toBe(3);
    expect(BOARD_ROLES).toHaveLength(3);
    expect(new Set(BOARD_ROLES).size).toBe(3);
    expect([...BOARD_ROLES].sort()).toEqual([...expectedRoles].sort());
  });
  it('defines all 39 distinct role/action expectations independently of implementation constants', () => {
    expect(Object.keys(allowed).sort()).toEqual([...expectedRoles].sort());
    expect(cases).toHaveLength(39);
    expect(new Set(cases.map(test => `${test.role}:${test.action}`)).size).toBe(39);
    for (const role of expectedRoles) {
      expect(cases.filter(test => test.role === role)).toHaveLength(13);
      expect(new Set(allowed[role]).size).toBe(allowed[role].length);
      for (const action of allowed[role]) expect(expectedActions).toContain(action);
    }
  });
});

describe('service role × action matrix, including direct calls', () => {
  it.each(cases)('$role / $action -> $permitted', async ({ role, action, permitted }) => {
    const readers = fixtureReaders(role);
    const service = createBoardAuthorization(readers);
    const operation = vi.fn(async () => 'completed');
    const result = service.runAuthorized({ actor: { userId: 'user-1' }, action, target: targetFor(action) }, operation);
    if (permitted) {
      await expect(result).resolves.toBe('completed');
      expect(operation).toHaveBeenCalledExactlyOnceWith({ userId: 'user-1', boardId: 'board-a', role, action });
    } else {
      await expect(result).rejects.toMatchObject({ statusCode: 403, message: 'Forbidden' });
      expect(operation).not.toHaveBeenCalled();
    }
    expect(readers.roles.findRole).toHaveBeenCalledExactlyOnceWith({ userId: 'user-1', boardId: 'board-a' });
  });
});

describe('default deny and principal boundary', () => {
  it.each([null, undefined, { userId: '' }, { userId: ' user-1' }])('requires a valid authenticated actor: %j', async actor => {
    const readers = fixtureReaders('Admin');
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor, action: 'board.delete',
      target: { kind: 'board', boardId: 'board-a' } }, operation)).rejects.toMatchObject({ statusCode: 401 });
    expect(operation).not.toHaveBeenCalled();
    expect(readers.roles.findRole).not.toHaveBeenCalled();
  });
  it.each([null, '', 'admin', 'Owner', '__proto__'])('rejects missing/unsupported membership role: %s', async role => {
    const readers = fixtureReaders(role);
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'board.read', target: targetFor('board.read') }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it.each(['board.member.changeRole', 'board.leave', 'board.transferAdmin', 'constructor', '', null, undefined])('denies an unlisted runtime action: %s', async action => {
    expect(canBoardAction('Admin', action)).toBe(false);
    const readers = fixtureReaders('Admin');
    const operation = vi.fn();
    const input = { actor: { userId: 'user-1' }, action, target: { kind: 'board', boardId: 'board-a' } } as BoardPermissionRequest;
    await expect(createBoardAuthorization(readers).runAuthorized(input, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
    expect(readers.roles.findRole).not.toHaveBeenCalled();
  });
  it.each([{ userId: 'other-user', boardId: 'board-a', role: 'Admin' },
    { userId: 'user-1', boardId: 'board-b', role: 'Admin' }])('rejects membership records with the wrong ID: %j', async record => {
    const readers = fixtureReaders();
    vi.mocked(readers.roles.findRole).mockResolvedValue(record);
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'board.delete', target: targetFor('board.delete') }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it('does not grant Board access from a Workspace role supplied in input', async () => {
    const operation = vi.fn();
    const input = { actor: { userId: 'user-1', workspaceRole: 'Admin' }, action: 'board.delete',
      target: { kind: 'board', boardId: 'board-a' }, role: 'Admin' } as BoardPermissionRequest;
    await expect(createBoardAuthorization(fixtureReaders(null)).runAuthorized(input, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
});

describe('resource scope from backend readers', () => {
  it.each([
    { action: 'list.update', target: { kind: 'list', listId: 'list-b', expectedBoardId: 'board-a' } },
    { action: 'card.update', target: { kind: 'card', cardId: 'card-b', expectedBoardId: 'board-a' } },
    { action: 'card.create', target: { kind: 'list', listId: 'list-b', expectedBoardId: 'board-a' } },
  ] as BoardPermissionRequest[])('rejects wrong Board for $action before invoking the operation', async example => {
    const readers = fixtureReaders('Admin');
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ ...example, actor: { userId: 'user-1' } }, operation))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
    expect(readers.roles.findRole).not.toHaveBeenCalled();
  });
  it('derives Board B from the Card even without a nested Board route', async () => {
    const readers = fixtureReaders('Admin');
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'card.update', target: { kind: 'card', cardId: 'card-b' } }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(readers.roles.findRole).toHaveBeenCalledExactlyOnceWith({ userId: 'user-1', boardId: 'board-b' });
    expect(operation).not.toHaveBeenCalled();
  });
  it('uses the actual Board B role, not the stronger Board A role', async () => {
    const readers = fixtureReaders();
    vi.mocked(readers.roles.findRole).mockImplementation(async input => ({ ...input, role: input.boardId === 'board-a' ? 'Admin' : 'Observer' }));
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'card.update', target: { kind: 'card', cardId: 'card-b' } }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it.each(['card', 'list', 'parent-list'] as const)('denies a missing %s resource', async missing => {
    const readers = fixtureReaders('Admin');
    const operation = vi.fn();
    if (missing === 'card') vi.mocked(readers.resources.findCard).mockResolvedValue(null);
    else vi.mocked(readers.resources.findList).mockResolvedValue(null);
    const action: BoardAction = missing === 'list' ? 'list.update' : 'card.update';
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' }, action,
      target: targetFor(action) }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it.each(['card-id', 'list-id', 'parent-id', 'empty-board'] as const)('rejects inconsistent resource reader data: %s', async fault => {
    const readers = fixtureReaders('Admin');
    if (fault === 'card-id') vi.mocked(readers.resources.findCard).mockResolvedValue({ id: 'other-card', listId: 'list-a' });
    if (fault === 'parent-id') vi.mocked(readers.resources.findCard).mockResolvedValue({ id: 'card-a', listId: '' });
    if (fault === 'list-id') vi.mocked(readers.resources.findList).mockResolvedValue({ id: 'other-list', boardId: 'board-a' });
    if (fault === 'empty-board') vi.mocked(readers.resources.findList).mockResolvedValue({ id: 'list-a', boardId: '' });
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'card.update', target: targetFor('card.update') }, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it.each([
    { kind: 'board', boardId: 'board-a' }, { kind: 'list', listId: 'list-a' },
    { kind: 'card', cardId: '' }, { kind: 'card', cardId: 'card-a', expectedBoardId: '' }, null,
  ])('does not bypass Card scope using a malformed or wrong-kind target: %j', async target => {
    const operation = vi.fn();
    const input = { actor: { userId: 'user-1' }, action: 'card.update', target } as BoardPermissionRequest;
    await expect(createBoardAuthorization(fixtureReaders('Admin')).runAuthorized(input, operation)).rejects.toMatchObject({ statusCode: 403 });
    expect(operation).not.toHaveBeenCalled();
  });
  it.each(['roles', 'card', 'list'] as const)('fails closed with a sanitized 503 on %s reader failure', async fault => {
    const readers = fixtureReaders('Admin');
    const failure = new Error('synthetic private driver details');
    if (fault === 'roles') vi.mocked(readers.roles.findRole).mockRejectedValue(failure);
    if (fault === 'card') vi.mocked(readers.resources.findCard).mockRejectedValue(failure);
    if (fault === 'list') vi.mocked(readers.resources.findList).mockRejectedValue(failure);
    const operation = vi.fn();
    await expect(createBoardAuthorization(readers).runAuthorized({ actor: { userId: 'user-1' },
      action: 'card.update', target: targetFor('card.update') }, operation))
      .rejects.toMatchObject({ statusCode: 503, message: 'Authorization unavailable' });
    expect(operation).not.toHaveBeenCalled();
  });
  it('passes backend operation failures through without disguising them as permission failures', async () => {
    const failure = new Error('synthetic operation failure');
    const operation = vi.fn(async () => { throw failure; });
    await expect(createBoardAuthorization(fixtureReaders()).runAuthorized({ actor: { userId: 'user-1' },
      action: 'card.update', target: targetFor('card.update') }, operation)).rejects.toBe(failure);
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
