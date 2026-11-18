export type ResetRecord = {
  userId: string; expiresAt: Date; usedAt: Date | null; revokedAt: Date | null;
};
export type ResetIssue = {
  id: string; token: string; tokenHash: string; createdAt: Date; expiresAt: Date;
};
export interface PasswordResetRepository {
  /** Commits quota independently, including for absent/ineligible users. Returns retry seconds or zero. */
  quota(identifierHash: string, now: Date): Promise<number>;
  /** Locks the user and atomically replaces token + enqueues via PBI-041. */
  issue(email: string, command: ResetIssue): Promise<void>;
  find(tokenHash: string): Promise<ResetRecord | undefined>;
  reset(tokenHash: string, userId: string, passwordHash: string, now: () => Date): Promise<boolean>;
}
