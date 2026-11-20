export type EmailVerificationRecord = {
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
};

export type EmailVerificationIssue = {
  id: string;
  token: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
};

export interface EmailVerificationRepository {
  /** Commits resend quota independently, including for absent/already-verified accounts. Returns retry seconds or 0. */
  quota(identifierHash: string, now: Date): Promise<number>;
  /** Locks the user and atomically replaces active token + enqueues verify_email via PBI-041. */
  issue(email: string, command: EmailVerificationIssue): Promise<void>;
  find(tokenHash: string): Promise<EmailVerificationRecord | undefined>;
  findUserEmail?(userId: string): Promise<string | null>;
  verify(tokenHash: string, userId: string, now: () => Date): Promise<boolean>;
}
