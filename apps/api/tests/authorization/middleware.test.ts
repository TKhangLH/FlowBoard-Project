import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { fixtureReaders, routeFixture } from './fixtures.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
function setup(role: string | null = 'Member', actor: { userId: string } | null = { userId: 'user-1' }) {
  const fixture = routeFixture(fixtureReaders(role), actor);
  apps.push(fixture.app);
  return fixture;
}
describe('Fastify adapter with synthetic auth and route fixtures only', () => {
  it('runs after the injected auth boundary and rechecks permission in the service', async () => {
    const f = setup();
    const response = await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a' });
    expect(response.statusCode).toBe(200);
    expect(f.authFixture).toHaveBeenCalledTimes(1);
    expect(f.readers.roles.findRole).toHaveBeenCalledTimes(2);
    expect(f.write).toHaveBeenCalledTimes(1);
  });
  it('does not write if permission changes after middleware but before service execution', async () => {
    const f = setup('Member');
    vi.mocked(f.readers.roles.findRole)
      .mockResolvedValueOnce({ userId: 'user-1', boardId: 'board-a', role: 'Member' })
      .mockResolvedValueOnce({ userId: 'user-1', boardId: 'board-a', role: 'Observer' });
    expect((await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a' })).statusCode).toBe(403);
    expect(f.readers.roles.findRole).toHaveBeenCalledTimes(2);
    expect(f.write).not.toHaveBeenCalled();
  });
  it.each(['Observer', 'Member'])('denies direct Board deletion for %s', async role => {
    const f = setup(role);
    expect((await f.app.inject({ method: 'DELETE', url: '/boards/board-a' })).statusCode).toBe(403);
    expect(f.write).not.toHaveBeenCalled();
  });
  it('rejects Observer write attempts despite forged body/header roles and actors', async () => {
    const f = setup('Observer');
    const response = await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a',
      headers: { 'x-role': 'Admin', 'x-user-id': 'admin-user', 'x-board-id': 'board-a' },
      payload: { role: 'Admin', actor: { userId: 'admin-user' }, userId: 'admin-user', boardId: 'board-a' } });
    expect(response.statusCode).toBe(403);
    expect(f.readers.roles.findRole).toHaveBeenCalledWith({ userId: 'user-1', boardId: 'board-a' });
    expect(f.write).not.toHaveBeenCalled();
  });
  it('does not accept a forged actor when authentication produced no principal', async () => {
    const f = setup('Admin', null);
    const response = await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a',
      headers: { 'x-user-id': 'user-1', 'x-role': 'Admin' }, payload: { userId: 'user-1', role: 'Admin' } });
    expect(response.statusCode).toBe(401);
    expect(f.write).not.toHaveBeenCalled();
    expect(f.readers.roles.findRole).not.toHaveBeenCalled();
  });
  it.each([null, 'Owner'])('denies missing or invalid backend membership: %s', async role => {
    const f = setup(role);
    expect((await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a' })).statusCode).toBe(403);
    expect(f.write).not.toHaveBeenCalled();
  });
  it.each([
    { method: 'PATCH' as const, url: '/boards/board-a/cards/card-b' },
    { method: 'POST' as const, url: '/boards/board-a/lists/list-b/cards' },
  ])('denies a foreign Board resource or parent List: $url', async request => {
    const f = setup('Admin');
    expect((await f.app.inject({ ...request, payload: { boardId: 'board-a', role: 'Admin' } })).statusCode).toBe(403);
    expect(f.write).not.toHaveBeenCalled();
  });
  it('allows Member Card creation only after resolving its parent List', async () => {
    const f = setup();
    expect((await f.app.inject({ method: 'POST', url: '/boards/board-a/lists/list-a/cards' })).statusCode).toBe(200);
    expect(f.readers.resources.findList).toHaveBeenCalledWith('list-a');
    expect(f.write).toHaveBeenCalledTimes(1);
  });
  it('returns a sanitized 503 when membership lookup fails, without running the writer', async () => {
    const f = setup('Admin');
    vi.mocked(f.readers.roles.findRole).mockRejectedValue(new Error('synthetic private driver details'));
    const response = await f.app.inject({ method: 'PATCH', url: '/boards/board-a/cards/card-a' });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('private driver details');
    expect(f.write).not.toHaveBeenCalled();
  });
});
