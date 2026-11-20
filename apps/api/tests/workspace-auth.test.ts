import { randomBytes, randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import type { WorkspaceRepository } from '../src/repository.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

let app: FastifyInstance | undefined;
afterEach(async () => { await app?.close(); });

it('shares login/refresh tokens with all workspace routes, retaining membership checks and logout', async () => {
  const settings = config();
  const passwords = await createPasswords(settings.argon2);
  const password = randomBytes(18).toString('hex');
  const user = fixtureUser(await passwords.hash(password));
  const repo = new MemoryRepository();
  repo.users.set(user.id, user);
  const workspaceId = randomUUID();
  const workspace = { id: workspaceId, name: 'Fixture', slug: 'fixture', description: null,
    ownerId: user.id, createdAt: new Date(), updatedAt: new Date() };
  const workspaceRepo: WorkspaceRepository = {
    createWorkspace: vi.fn(async () => workspace),
    listWorkspacesByUser: vi.fn(async () => ({ memberWorkspaces: [{ ...workspace, role: 'OWNER' as const, memberCount: 1, guestCount: 0 }], guestWorkspaces: [] })),
    getWorkspaceById: vi.fn(async () => ({ ...workspace, role: 'OWNER' as const })),
    updateWorkspace: vi.fn(async () => workspace), deleteWorkspace: vi.fn(async () => true),
    getMemberRole: vi.fn(async () => 'OWNER' as const), addMember: vi.fn(async () => {}),
    updateMemberRole: vi.fn(async () => true), removeMember: vi.fn(async () => true),
    listMembers: vi.fn(async () => ({ members: [], guests: [] })),
  };
  app = await buildApp({ config: settings, repo, passwords, workspaceRepo });
  await app.ready(); // Duplicate route/plugin registration fails here.
  expect((await app.inject('/health')).statusCode).toBe(200);
  const routes = [
    ['POST', '/api/workspaces'], ['GET', '/api/workspaces'],
    ['GET', `/api/workspaces/${workspaceId}`], ['PATCH', `/api/workspaces/${workspaceId}`],
    ['DELETE', `/api/workspaces/${workspaceId}`], ['POST', `/api/workspaces/${workspaceId}/members`],
    ['GET', `/api/workspaces/${workspaceId}/members`],
    ['PATCH', `/api/workspaces/${workspaceId}/members/${user.id}`],
    ['DELETE', `/api/workspaces/${workspaceId}/members/${user.id}`],
  ] as const;
  for (const [method, url] of routes) {
    expect((await app.inject({ method, url })).statusCode).toBe(401);
  }
  expect(workspaceRepo.getMemberRole).not.toHaveBeenCalled();
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: origin,
    payload: { email: user.email, password } });
  expect(login.statusCode).toBe(200);
  const headers = { authorization: `Bearer ${login.json().data.accessToken}` };
  const list = await app.inject({ url: '/api/workspaces', headers });
  expect(list.statusCode).toBe(200);
  expect(list.json().data.memberWorkspaces[0]).toMatchObject({ role: 'OWNER', memberCount: 1 });
  expect(list.json().data.guestWorkspaces).toEqual([]);
  const listedMembers = await app.inject({ url: `/api/workspaces/${workspaceId}/members`, headers });
  expect(listedMembers.json().data).toEqual({ members: [], guests: [] });
  expect(workspaceRepo.listWorkspacesByUser).toHaveBeenCalledExactlyOnceWith(user.id);
  expect((await app.inject({ url: `/api/workspaces/${workspaceId}`, headers })).statusCode).toBe(200);
  expect(workspaceRepo.getMemberRole).toHaveBeenCalledWith(workspaceId, user.id);
  expect(workspaceRepo.getWorkspaceById).toHaveBeenCalledWith(workspaceId, user.id);
  vi.mocked(workspaceRepo.getMemberRole).mockResolvedValueOnce(null);
  expect((await app.inject({ url: `/api/workspaces/${workspaceId}`, headers })).statusCode).toBe(403);
  const refresh = await app.inject({ method: 'POST', url: '/api/auth/refresh',
    headers: { ...origin, cookie: `refresh_token=${login.cookies[0].value}` } });
  expect(refresh.statusCode).toBe(200);
  expect((await app.inject({ url: '/api/workspaces',
    headers: { authorization: `Bearer ${refresh.json().data.accessToken}` } })).statusCode).toBe(200);
  expect((await app.inject({ url: '/api/workspaces',
    headers: { authorization: `Bearer ${refresh.cookies[0].value}` } })).statusCode).toBe(401);
  const logout = await app.inject({ method: 'POST', url: '/api/auth/logout',
    headers: { ...origin, cookie: `refresh_token=${refresh.cookies[0].value}` } });
  expect(logout.statusCode).toBe(200);
  repo.users.delete(user.id);
  expect((await app.inject({ url: '/api/workspaces', headers })).statusCode).toBe(401);
});
