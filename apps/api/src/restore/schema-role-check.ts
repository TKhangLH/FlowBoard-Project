import { createReadStream } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { createNoLoginRoleSql, supabaseRoles } from './disposable-roles.js';
import { PostgresCommandError } from './postgres-error.js';
import { PostgresRestore } from './pg.js';

export async function checkSchemaRoles(archive: string, sha256: string, directory: string,
  pg: PostgresRestore, maintenance: Pool) {
  const path = join(directory, 'schema-check.dump');
  const missingRoles: NonNullable<PostgresCommandError['missingRole']>[] = [];
  try {
    // Snapshot the read-only input first. The same verified file feeds every attempt.
    await copyFile(archive, path);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest('hex') !== sha256) return { status: 'FAIL', code: 'ARCHIVE_CHECKSUM', missingRoles };
    await pg.validateArchive(path);
    // One transaction per attempt. A failure leaves the database empty; only
    // cluster-wide NOLOGIN placeholders survive between attempts.
    for (let attempt = 0; attempt <= supabaseRoles.length; attempt++) {
      try {
        await pg.restoreSchema(path);
        return { status: 'PASS', missingRoles };
      } catch (error) {
        const role = error instanceof PostgresCommandError ? error.missingRole : undefined;
        if (!role || missingRoles.includes(role)) throw error;
        await maintenance.query(createNoLoginRoleSql(role));
        missingRoles.push(role);
      }
    }
    return { status: 'FAIL', code: 'ROLE_CHECK_LIMIT', missingRoles };
  } catch (error) {
    return { status: 'FAIL', code: error instanceof PostgresCommandError ? error.postgresError : 'SCHEMA_CHECK_FAILED',
      missingRoles };
  }
}
