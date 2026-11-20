import { randomBytes, randomUUID } from 'node:crypto';
import { AuthError } from '../auth.js';
import { safeFailure } from '../diagnostics.js';
import { digest } from '../tokens.js';
import type { EmailVerificationRepository } from './contracts.js';

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const INVALID_VERIFY_MESSAGE = 'Token xác minh email không hợp lệ hoặc đã hết hạn.';
export const VERIFY_SUCCESS_MESSAGE = 'Xác minh email thành công.';
export const RESEND_SUCCESS_MESSAGE =
  'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.';
export const RESEND_RATE_LIMIT_MESSAGE = 'Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau.';

export function createEmailVerification(
  repo: EmailVerificationRepository,
  now: () => Date,
  log: (event: string, failure?: ReturnType<typeof safeFailure>) => void = () => {},
) {
  const invalid = () => new AuthError(400, INVALID_VERIFY_MESSAGE);

  async function issueTokenForEmail(email: string) {
    const token = randomBytes(32).toString('base64url');
    const createdAt = now();
    await repo.issue(email, {
      id: randomUUID(),
      token,
      tokenHash: digest(token),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + EMAIL_VERIFICATION_TTL_MS),
    });
  }

  return {
    async sendOnRegister(inputEmail: string) {
      const email = inputEmail.trim().toLowerCase();
      try {
        await issueTokenForEmail(email);
      } catch (error) {
        log('email_verification_register_issue_failed', safeFailure(error, 'email_verification.issue'));
      }
    },

    async resend(inputEmail: string) {
      const email = inputEmail.trim().toLowerCase();
      const retry = await repo.quota(digest(email), now());
      if (retry) {
        throw new AuthError(429, RESEND_RATE_LIMIT_MESSAGE, retry);
      }
      try {
        await issueTokenForEmail(email);
      } catch (error) {
        log('email_verification_resend_issue_failed', safeFailure(error, 'email_verification.issue'));
      }
    },

    async resolveEmailForUser(userId: string) {
      return (await repo.findUserEmail?.(userId)) ?? null;
    },

    async verify(token: string) {
      const reject = (code: string): never => {
        log('email_verification_verify_rejected', {
          step: 'email_verification.verify',
          code,
        });
        throw invalid();
      };

      if (
        !/^[A-Za-z0-9_-]{43}$/.test(token)
        || Buffer.from(token, 'base64url').toString('base64url') !== token
      ) {
        return reject('TOKEN_INVALID_FORMAT');
      }
      const hash = digest(token);
      let record;
      try {
        record = await repo.find(hash);
      } catch (error) {
        log('email_verification_verify_failed', safeFailure(error, 'email_verification.verify'));
        throw error;
      }

      if (!record) return reject('TOKEN_NOT_FOUND');
      if (record.usedAt) return reject('TOKEN_ALREADY_USED');
      if (record.revokedAt) return reject('TOKEN_REVOKED');
      if (record.expiresAt <= now()) return reject('TOKEN_EXPIRED');

      let verified: boolean;
      try {
        verified = await repo.verify(hash, record.userId, now);
      } catch (error) {
        log('email_verification_verify_failed', safeFailure(error, 'email_verification.verify'));
        throw error;
      }
      if (!verified) return reject('TOKEN_STATE_CHANGED');
    },
  };
}

export type EmailVerificationService = ReturnType<typeof createEmailVerification>;
