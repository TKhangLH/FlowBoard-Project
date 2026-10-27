import type { users, refreshTokens, loginAttempts } from './db/schema.js';

export type User = typeof users.$inferSelect;
export type Refresh = typeof refreshTokens.$inferSelect;
export type Attempt = typeof loginAttempts.$inferSelect;
export interface Transaction {
  lockAttempt(identifierHash: string, now: Date): Promise<Attempt>;
  findUser(email: string): Promise<User | undefined>;
  lockUser(id: string): Promise<User | undefined>;
  saveAttempt(attempt: Attempt): Promise<void>;
  saveLoginState(user: User): Promise<void>;
  findRefresh(id: string): Promise<Refresh | undefined>;
  insertRefresh(token: Refresh): Promise<void>;
  useRefresh(id: string, now: Date): Promise<void>;
  revokeFamily(userId: string, familyId: string, now: Date): Promise<void>;
}
export interface Repository {
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  userExists(id: string): Promise<boolean>;
  cleanupAttempts(cutoff: Date, now: Date, limit: number): Promise<number>;
}
