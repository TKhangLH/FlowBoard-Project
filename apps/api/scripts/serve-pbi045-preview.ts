import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { buildApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { createRepository } from '../src/db/repository.js';
import { createWorkspaceRepository } from '../src/repository.js';
import { createBoardRepository } from '../src/boards/board.repository.js';
import { createBoardOperationsRepository } from '../src/authorization/operations.repository.js';
import { createCardAssigneePostgresRepository } from '../src/cards/card.assignees.repository.js';
import { createInvitationService } from '../src/invitations/service.js';
import { users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts } from '../src/db/schema.js';
import { createCurrentTable } from '../tests/invitation.ddl.fixture.js';
import { requirePbi045Database } from '../tests/pbi045-disposable-guard.js';
import { emailConfig } from '../tests/email.fixture.js';

/** Local, disposable preview only. No environment-file loading or shared DB.
 * Starts empty: register through the normal UI and use synthetic data only.
 * Emails go to the real outbox; no SMTP worker is started in this preview.
 */
export async function servePbi045Preview(env: NodeJS.ProcessEnv): Promise<void> {
  const guarded = requirePbi045Database(env);
  const pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false });
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  try {
    const marker = (await pool.query('SELECT run_id FROM pbi045_disposable_marker')).rows;
    const cluster = (await pool.query('SHOW cluster_name')).rows[0].cluster_name;
    if (marker.length !== 1 || marker[0].run_id !== guarded.runId || cluster !== `flowboard_pbi045_${guarded.runId}`) {
      throw new Error('Preview database identity mismatch');
    }
    for (const table of [users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts]) {
      await createCurrentTable(pool, table);
    }
    for (const migration of ['0007_email_jobs.sql', '0008_invitations.sql']) {
      await pool.query(await readFile(new URL(`../drizzle/${migration}`, import.meta.url), 'utf8'));
    }
    const settings = readConfig({ NODE_ENV: 'test', PORT: '3001', DATABASE_URL: guarded.connectionString,
      JWT_SECRET: randomBytes(48).toString('hex'),
      AUTH_ALLOWED_ORIGINS: 'http://127.0.0.1:5173,http://localhost:5173' });
    const db = drizzle(pool);
    app = await buildApp({ config: settings, repo: createRepository(pool),
      workspaceRepo: createWorkspaceRepository(db), boardRepo: createBoardRepository(db),
      boardOperationsRepo: createBoardOperationsRepository(pool),
      cardAssigneeRepo: createCardAssigneePostgresRepository(pool),
      invitationService: createInvitationService(pool, emailConfig({ EMAIL_APP_URL: 'http://127.0.0.1:5173' })),
    });
    // Matches Vite's existing localhost:3001 proxy; never listens on the LAN.
    await app.listen({ host: 'localhost', port: settings.port });
    console.log('PBI-045 preview API ready on localhost:3001; empty disposable database, normal Auth and invitation API.');
    console.log('Register with synthetic data in the FE. SMTP delivery is disabled; queued invitations and share links are available.');
    await new Promise<void>(resolve => {
      const stop = () => { process.off('SIGINT', stop); process.off('SIGTERM', stop); resolve(); };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
  } finally {
    await app?.close();
    await pool.end();
  }
}
