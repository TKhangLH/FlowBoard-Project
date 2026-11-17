import { randomBytes, randomUUID } from 'node:crypto';
import { AuthError } from '../auth.js';
import type { Passwords } from '../password.js';
import { digest } from '../tokens.js';
import type { PasswordResetRepository } from './contracts.js';

export const INVALID_RESET_MESSAGE = 'Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ';
export const FORGOT_MESSAGE = 'Nếu email bạn đã nhập có trong hệ thống, chúng tôi đã gửi một liên kết đặt lại mật khẩu đến địa chỉ đó.';
export const RESET_MESSAGE = 'Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập.';
export function createPasswordReset(repo: PasswordResetRepository, passwords: Passwords, now: () => Date,
  log: (event: string) => void = () => {}) {
  const invalid = () => new AuthError(400, INVALID_RESET_MESSAGE);
  return {
    async forgot(input: string) {
      const email = input.trim().toLowerCase();
      const retry = await repo.quota(digest(email), now());
      if (retry) throw new AuthError(429, 'Quá nhiều yêu cầu. Vui lòng thử lại sau.', retry);
      const token = randomBytes(32).toString('base64url');
      const createdAt = now();
      try {
        await repo.issue(email, { id: randomUUID(), token, tokenHash: digest(token), createdAt,
          expiresAt: new Date(createdAt.getTime() + 20 * 60 * 1000) });
      } catch {
        // Never expose an eligible-account-only enqueue failure through the public API.
        log('password_reset_issue_failed');
      }
    },
    async reset(token: string, password: string) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token) || Buffer.from(token, 'base64url').toString('base64url') !== token) throw invalid();
      const hash = digest(token);
      const record = await repo.find(hash);
      if (!record || record.usedAt || record.revokedAt || record.expiresAt <= now()) throw invalid();
      const passwordHash = await passwords.hash(password);
      if (!await repo.reset(hash, record.userId, passwordHash, now)) throw invalid();
    },
  };
}
export type PasswordResetService = ReturnType<typeof createPasswordReset>;
