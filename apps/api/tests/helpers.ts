import { randomBytes, randomUUID } from 'node:crypto';
import type { Repository, User, Refresh, Attempt } from '../src/repository.js';
import { readConfig } from '../src/config.js';

// Synthetic fixtures only; no environment credentials or real user data.
export const config = () => readConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://localhost/flowboard_test',
  JWT_SECRET: randomBytes(48).toString('hex'), AUTH_ALLOWED_ORIGINS: 'http://localhost:5173' });
export const origin = { origin: 'http://localhost:5173' };
export function fixtureUser(passwordHash: string | null): User {
  return { id: randomUUID(), email: 'fixture@example.invalid', fullName: 'Synthetic User', avatarUrl: null, passwordHash,
    emailVerifiedAt: null, authVersion: 0, failedLoginCount: 0, lockedUntil: null, createdAt: new Date(), updatedAt: new Date() };
}
export class MemoryRepository implements Repository {
  users = new Map<string, User>();
  googleIdentities = new Map<string, { userId: string; email: string | null }>();
  refresh = new Map<string, Refresh>();
  attempts = new Map<string, Attempt>();
  avatarCleanupJobs = new Map<string, { avatarUrl: string; deleteAfter: Date; deletedAt: Date | null }>();
  failInsert = false;
  failUse = false;
  failRevoke = false;
  failSave = false;
  private tail = Promise.resolve();
  async scheduleAvatarCleanup(avatarUrl: string, deleteAfter: Date) {
    this.avatarCleanupJobs.set(avatarUrl, { avatarUrl, deleteAfter: new Date(deleteAfter.getTime()), deletedAt: null });
  }
  async cleanupAvatars(
    remove: (avatarUrl: string) => Promise<void>,
    now: Date,
    limit = 25,
    onlyUrl?: string,
  ): Promise<{ deleted: number; failed: number }> {
    const due = [...this.avatarCleanupJobs.values()]
      .filter(job => job.deletedAt === null
        && job.deleteAfter <= now
        && (!onlyUrl || job.avatarUrl === onlyUrl))
      .sort((a, b) => a.deleteAfter.getTime() - b.deleteAfter.getTime() || a.avatarUrl.localeCompare(b.avatarUrl))
      .slice(0, limit);

    let deleted = 0;
    let failed = 0;
    for (const job of due) {
      const stillReferenced = [...this.users.values()].some(u => u.avatarUrl === job.avatarUrl);
      if (stillReferenced) {
        job.deletedAt = new Date(now.getTime());
        continue;
      }
      try {
        await remove(job.avatarUrl);
        job.deletedAt = new Date(now.getTime());
        deleted++;
      } catch {
        job.deleteAfter = new Date(now.getTime() + 60_000);
        failed++;
      }
    }
    return { deleted, failed };
  }
  async userExists(id: string, authVersion?: number) {
    const user = this.users.get(id);
    return !!user && (authVersion === undefined || user.authVersion === authVersion);
  }
  async cleanupAttempts(cutoff: Date, now: Date, limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || cutoff > now) throw new Error('Invalid cleanup bounds');
    // Behavioral fake only: does not model PostgreSQL row locking or SKIP LOCKED.
    const rows = [...this.attempts.values()].filter(row => row.updatedAt < cutoff &&
      (!row.lockedUntil || row.lockedUntil <= now))
      .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime() || a.identifierHash.localeCompare(b.identifierHash))
      .slice(0, limit);
    for (const row of rows) this.attempts.delete(row.identifierHash);
    return rows.length;
  }
  async transaction<T>(work: Parameters<Repository['transaction']>[0]): Promise<T> {
    const before = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await before;
    const snapshot = structuredClone({
      users: this.users,
      googleIdentities: this.googleIdentities,
      refresh: this.refresh,
      attempts: this.attempts,
      avatarCleanupJobs: this.avatarCleanupJobs,
    });
    try {
      return await work({
        lockAttempt: async (identifierHash, now) => {
          if (!this.attempts.has(identifierHash)) this.attempts.set(identifierHash,
            { identifierHash, failedLoginCount: 0, lockedUntil: null, updatedAt: now });
          this.attempts.get(identifierHash)!.updatedAt = now;
          return structuredClone(this.attempts.get(identifierHash)!);
        },
        findUser: async email => structuredClone([...this.users.values()].find(u => u.email.trim().toLowerCase() === email)),
        createUser: async ({ fullName, email, passwordHash, now }) => {
          if (this.failInsert) throw new Error('Synthetic write failure');
          const user: User = {
            id: randomUUID(),
            email,
            fullName,
            avatarUrl: null,
            passwordHash,
            emailVerifiedAt: null,
            authVersion: 0,
            failedLoginCount: 0,
            lockedUntil: null,
            createdAt: now,
            updatedAt: now,
          };
          this.users.set(user.id, user);
          return structuredClone(user);
        },
        google: {
          lockSubject: async () => {}, // This fixture serializes transactions.
          findUserId: async subject => this.googleIdentities.get(subject)?.userId,
          findByUser: async userId => {
            const entry = [...this.googleIdentities].find(([, identity]) => identity.userId === userId);
            return entry ? { subject: entry[0], email: entry[1].email } : undefined;
          },
          createUser: async ({ fullName, email, now }) => {
            if ([...this.users.values()].some(user => user.email.trim().toLowerCase() === email)) return;
            const user = { ...fixtureUser(null), fullName, email, emailVerifiedAt: now, createdAt: now, updatedAt: now };
            this.users.set(user.id, user);
            return structuredClone(user);
          },
          linkUser: async (subject, userId, email) => {
            if (this.googleIdentities.has(subject) || [...this.googleIdentities.values()].some(link => link.userId === userId)) return false;
            this.googleIdentities.set(subject, { userId, email });
            return true;
          },
          updateEmail: async (subject, email) => {
            const link = this.googleIdentities.get(subject);
            if (link) link.email = email;
          },
          unlinkUser: async (subject, userId) => {
            if (this.googleIdentities.get(subject)?.userId === userId) this.googleIdentities.delete(subject);
          },
        },
        updateProfile: async (userId, input) => {
          if (this.failSave) throw new Error('Synthetic write failure');
          const user = this.users.get(userId);
          if (!user) return undefined;
          if (input.fullName !== undefined) user.fullName = input.fullName;
          if (input.avatarUrl !== undefined) user.avatarUrl = input.avatarUrl;
          user.updatedAt = input.now;
          return structuredClone(user);
        },
        enqueueAvatarCleanup: async (avatarUrl, deleteAfter) => {
          this.avatarCleanupJobs.set(avatarUrl, {
            avatarUrl,
            deleteAfter: new Date(deleteAfter.getTime()),
            deletedAt: null,
          });
        },
        updatePassword: async (userId, input) => {
          if (this.failSave) throw new Error('Synthetic write failure');
          const user = this.users.get(userId);
          if (!user) return undefined;
          user.passwordHash = input.passwordHash;
          user.authVersion += 1;
          user.updatedAt = input.now;
          return structuredClone(user);
        },
        lockUser: async id => structuredClone(this.users.get(id)),
        saveAttempt: async row => { if (this.failSave) throw new Error('Synthetic write failure'); this.attempts.set(row.identifierHash, row); },
        saveLoginState: async row => { this.users.set(row.id, row); },
        findRefresh: async id => structuredClone(this.refresh.get(id)),
        insertRefresh: async row => { if (this.failInsert) throw new Error('Synthetic write failure'); this.refresh.set(row.id, row); },
        useRefresh: async (id, now) => { if (this.failUse) throw new Error('Synthetic write failure'); this.refresh.get(id)!.usedAt = now; },
        revokeFamily: async (userId, familyId, now) => {
          if (this.failRevoke) throw new Error('Synthetic write failure');
          for (const row of this.refresh.values()) if (row.userId === userId && row.familyId === familyId) row.revokedAt = now;
        },
      }) as T;
    } catch (error) {
      Object.assign(this, snapshot);
      throw error;
    } finally { release(); }
  }
}
