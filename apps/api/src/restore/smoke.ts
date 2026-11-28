import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { buildApp } from '../app.js';
import { readConfig } from '../config.js';
import { createRepository } from '../db/repository.js';
import { createWorkspaceRepository } from '../repository.js';
import type { Smoke, SmokeResult } from './runner.js';
export function apiSmoke(pool: Pool, uri: string, account?: { email: string; password: string }): Smoke {
  return async () => {
    if (!account?.email || !account.password) return { status: 'BLOCKED' };
    const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: uri, JWT_SECRET: randomBytes(48).toString('hex'),
      AUTH_ALLOWED_ORIGINS: 'http://localhost:5173' });
    // Use drizzle directly: db/db.ts loads dotenv and must not be imported here.
    const app = await buildApp({ config, repo: createRepository(pool),
      workspaceRepo: createWorkspaceRepository(drizzle(pool)), logger: false });
    const checks: SmokeResult = { status: 'FAIL' };
    try {
      await app.listen({ host: '127.0.0.1', port: 0 });
      const address = app.server.address();
      if (!address || typeof address === 'string') return { status: 'FAIL' };
      const base = `http://127.0.0.1:${address.port}`;
      const request = (path: string, init?: RequestInit) => fetch(base + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) });
      checks.health = (await request('/health')).ok ? 'PASS' : 'FAIL';
      if (checks.health !== 'PASS') return checks;
      const login = await request('/api/auth/login', { method: 'POST', headers: { origin: config.origins[0], 'content-type': 'application/json' }, body: JSON.stringify(account) });
      checks.login = login.ok ? 'PASS' : 'FAIL';
      if (checks.login !== 'PASS') return checks;
      const token = (await login.json()).data?.accessToken;
      if (typeof token !== 'string' || !token) { checks.login = 'FAIL'; return checks; }
      const profile = await request('/api/users/me', { headers: { authorization: `Bearer ${token}` } });
      if (!profile.ok) { checks.profile = 'FAIL'; return checks; }
      const body = await profile.json();
      checks.profile = body.data?.email === account.email.trim().toLowerCase() ? 'PASS' : 'FAIL';
      if (checks.profile !== 'PASS') return checks;
      // Select an accessible workspace already present in the restored database.
      // Never create business data or print its contents to manufacture evidence.
      const workspace = (await pool.query(`SELECT w.id, w.name FROM public.workspaces w
        JOIN public.workspace_members m ON m.workspace_id=w.id
        JOIN public.users u ON u.id=m.user_id WHERE lower(btrim(u.email))=$1
        ORDER BY w.id LIMIT 1`, [account.email.trim().toLowerCase()])).rows[0];
      if (!workspace) { checks.business = 'BLOCKED'; checks.status = 'BLOCKED'; return checks; }
      const response = await request(`/api/workspaces/${workspace.id}`, { headers: { authorization: `Bearer ${token}` } });
      if (!response.ok) { checks.business = 'FAIL'; return checks; }
      const business = (await response.json()).data;
      checks.business = business?.id === workspace.id && business?.name === workspace.name ? 'PASS' : 'FAIL';
      checks.status = checks.business;
      return checks;
    } finally { await app.close(); }
  };
}
