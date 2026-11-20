import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { loginAttempts, refreshTokens, users } from './schema.js';
import type { Repository } from '../repository.js';

export function createRepository(pool: Pool): Repository {
  const db = drizzle(pool);
  return {
    async cleanupAttempts(cutoff, now, limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || cutoff > now) {
        throw new Error('Invalid cleanup bounds');
      }
      // One atomic statement. Skip in-flight logins and coordinate other cleanup workers.
      const result = await db.execute(sql`
        WITH stale AS (
          SELECT identifier_hash FROM ${loginAttempts}
          WHERE updated_at < ${cutoff} AND (locked_until IS NULL OR locked_until <= ${now})
          ORDER BY updated_at, identifier_hash
          LIMIT ${limit} FOR UPDATE SKIP LOCKED
        )
        DELETE FROM ${loginAttempts} AS attempts USING stale
        WHERE attempts.identifier_hash = stale.identifier_hash
        RETURNING attempts.identifier_hash
      `);
      return result.rowCount ?? 0;
    },
    async userExists(id, authVersion) {
      return (await db.select({ id: users.id }).from(users).where(and(eq(users.id, id),
        authVersion === undefined ? undefined : eq(users.authVersion, authVersion)))).length > 0;
    },
    transaction(work) {
      return db.transaction(async dbtx => work({
        async lockAttempt(identifierHash, now) {
          // Upsert acquires the row lock and returns state in one statement. A concurrent
          // cleanup cannot delete between ON CONFLICT DO NOTHING and a separate SELECT.
          const [row] = await dbtx.insert(loginAttempts).values({ identifierHash, updatedAt: now })
            .onConflictDoUpdate({ target: loginAttempts.identifierHash, set: { updatedAt: now } }).returning();
          return row;
        },
        async findUser(email) {
          const [row] = await dbtx.select().from(users).where(sql`lower(btrim(${users.email})) = ${email}`).for('update');
          return row;
        },
        async createUser({ fullName, email, passwordHash, now }) {
          const [row] = await dbtx.insert(users).values({
            fullName,
            email,
            passwordHash,
            createdAt: now,
            updatedAt: now,
          }).returning();
          return row;
        },
        async lockUser(id) {
          const [row] = await dbtx.select().from(users).where(eq(users.id, id)).for('update');
          return row;
        },
        async updateProfile(userId, input) {
          const patch: { fullName?: string; avatarUrl?: string | null; updatedAt: Date } = {
            updatedAt: input.now,
          };
          if (input.fullName !== undefined) patch.fullName = input.fullName;
          if (input.avatarUrl !== undefined) patch.avatarUrl = input.avatarUrl;
          const [row] = await dbtx.update(users).set(patch).where(eq(users.id, userId)).returning();
          return row;
        },
        async updatePassword(userId, input) {
          const [row] = await dbtx
            .update(users)
            .set({
              passwordHash: input.passwordHash,
              authVersion: sql`${users.authVersion} + 1`,
              updatedAt: input.now,
            })
            .where(eq(users.id, userId))
            .returning();
          return row;
        },
        async saveAttempt(row) {
          await dbtx.update(loginAttempts).set(row).where(eq(loginAttempts.identifierHash, row.identifierHash));
        },
        async saveLoginState(row) {
          await dbtx.update(users).set({ failedLoginCount: row.failedLoginCount, lockedUntil: row.lockedUntil,
            updatedAt: row.updatedAt }).where(eq(users.id, row.id));
        },
        async findRefresh(id) {
          const [row] = await dbtx.select().from(refreshTokens).where(eq(refreshTokens.id, id)).for('update');
          return row;
        },
        async insertRefresh(row) { await dbtx.insert(refreshTokens).values(row); },
        async useRefresh(id, now) { await dbtx.update(refreshTokens).set({ usedAt: now }).where(eq(refreshTokens.id, id)); },
        async revokeFamily(userId, familyId, now) {
          await dbtx.update(refreshTokens).set({ revokedAt: now })
            .where(and(eq(refreshTokens.userId, userId), eq(refreshTokens.familyId, familyId)));
        },
      }));
    },
  };
}
