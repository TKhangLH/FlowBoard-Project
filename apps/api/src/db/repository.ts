import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { avatarCleanupJobs, googleIdentities, loginAttempts, refreshTokens, users } from './schema.js';
import type { Repository } from '../repository.js';

export function createRepository(pool: Pool): Repository {
  const db = drizzle(pool);
  return {
    async scheduleAvatarCleanup(avatarUrl, deleteAfter) {
      await db.insert(avatarCleanupJobs).values({
        avatarUrl,
        deleteAfter,
        deletedAt: null,
        createdAt: deleteAfter,
      }).onConflictDoUpdate({
        target: avatarCleanupJobs.avatarUrl,
        set: { deleteAfter, deletedAt: null },
      });
    },
    async cleanupAvatars(remove, now, limit = 25, onlyUrl) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
        throw new Error('Invalid avatar cleanup limit');
      }
      let deleted = 0;
      let failed = 0;

      for (let i = 0; i < limit; i++) {
        const client = await pool.connect();
        let found = false;
        try {
          await client.query('BEGIN');
          const { rows } = await client.query<{ avatar_url: string }>(
            `SELECT avatar_url
             FROM avatar_cleanup_jobs
             WHERE delete_after <= $1
               AND deleted_at IS NULL
               AND ($2::text IS NULL OR avatar_url = $2)
             ORDER BY delete_after, avatar_url
             LIMIT 1
             FOR UPDATE SKIP LOCKED`,
            [now, onlyUrl ?? null],
          );
          if (rows.length > 0) {
            found = true;
            const avatarUrl = rows[0].avatar_url;
            const live = await client.query(
              'SELECT id FROM users WHERE avatar_url = $1 LIMIT 1',
              [avatarUrl],
            );
            if (live.rows.length > 0) {
              await client.query(
                'UPDATE avatar_cleanup_jobs SET deleted_at = $2 WHERE avatar_url = $1',
                [avatarUrl, now],
              );
            } else {
              let removed = false;
              try {
                await remove(avatarUrl);
                removed = true;
              } catch {
                failed++;
              }
              if (removed) {
                await client.query(
                  'UPDATE avatar_cleanup_jobs SET deleted_at = $2 WHERE avatar_url = $1',
                  [avatarUrl, now],
                );
                deleted++;
              } else {
                const retryAt = new Date(now.getTime() + 60_000);
                await client.query(
                  'UPDATE avatar_cleanup_jobs SET delete_after = $2 WHERE avatar_url = $1',
                  [avatarUrl, retryAt],
                );
              }
            }
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          client.release();
        }
        if (!found) break;
      }

      return { deleted, failed };
    },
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
        google: {
          async lockSubject(subject) {
            await dbtx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'google:' + subject}, 0))`);
          },
          async findUserId(subject) {
            const [row] = await dbtx.select({ userId: googleIdentities.userId }).from(googleIdentities)
              .where(eq(googleIdentities.subject, subject));
            return row?.userId;
          },
          async findByUser(userId) {
            const [row] = await dbtx.select({ subject: googleIdentities.subject, email: googleIdentities.email })
              .from(googleIdentities).where(eq(googleIdentities.userId, userId));
            return row;
          },
          async createUser({ fullName, email, now }) {
            const [row] = await dbtx.insert(users).values({
              id: randomUUID(),
              fullName,
              email,
              emailVerifiedAt: now,
              createdAt: now,
              updatedAt: now,
            }).onConflictDoNothing().returning();
            return row;
          },
          async linkUser(subject, userId, email) {
            const rows = await dbtx.insert(googleIdentities).values({ subject, userId, email })
              .onConflictDoNothing().returning({ subject: googleIdentities.subject });
            return rows.length > 0;
          },
          async updateEmail(subject, email) {
            await dbtx.update(googleIdentities).set({ email }).where(and(
              eq(googleIdentities.subject, subject), sql`${googleIdentities.email} is distinct from ${email}`,
            ));
          },
          async unlinkUser(subject, userId) {
            await dbtx.delete(googleIdentities).where(and(eq(googleIdentities.subject, subject), eq(googleIdentities.userId, userId)));
          },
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
        async enqueueAvatarCleanup(avatarUrl, deleteAfter) {
          await dbtx.insert(avatarCleanupJobs).values({
            avatarUrl,
            deleteAfter,
            deletedAt: null,
            createdAt: deleteAfter,
          }).onConflictDoUpdate({
            target: avatarCleanupJobs.avatarUrl,
            set: { deleteAfter, deletedAt: null },
          });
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
