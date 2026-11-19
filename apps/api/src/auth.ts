import type { Config } from './config.js';
import type { Passwords } from './password.js';
import type { Repository } from './repository.js';
import { digest, type Tokens } from './tokens.js';
import { atStep } from './diagnostics.js';

export const LOGIN_MESSAGE = 'Email hoặc mật khẩu không đúng. Vui lòng thử lại.';
export const EMAIL_EXISTS_MESSAGE = 'Email này đã được sử dụng. Bạn có muốn đăng nhập không?';

export class AuthError extends Error {
  constructor(public status: number, message: string, public retryAfter?: number) {
    super(message);
  }
}

export function createAuth(
  repo: Repository,
  passwords: Passwords,
  tokens: Tokens,
  config: Config,
  now: () => Date,
) {
  const denied = () => new AuthError(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');

  return {
    async login(email: string, password: string) {
      const result = await atStep('login.transaction', () => repo.transaction(async tx => {
        const attempt = await atStep('login.lock_attempt', () => tx.lockAttempt(digest(email), now()));
        const user = await atStep('login.find_user', () => tx.findUser(email));
        const checkedAt = now();
        const lockedUntil = Math.max(
          attempt.lockedUntil?.getTime() ?? 0,
          user?.lockedUntil?.getTime() ?? 0,
        );
        if (lockedUntil > checkedAt.getTime()) {
          return new AuthError(429, LOGIN_MESSAGE, Math.ceil((lockedUntil - checkedAt.getTime()) / 1000));
        }

        const matches = await atStep('login.verify_password', () => passwords.verify(password, user?.passwordHash ?? null));
        const time = now();
        const previousFailures = lockedUntil > 0
          ? 0
          : Math.max(attempt.failedLoginCount, user?.failedLoginCount ?? 0);
        attempt.failedLoginCount = matches ? 0 : previousFailures + 1;
        attempt.lockedUntil = !matches && attempt.failedLoginCount >= config.maxFailures
          ? new Date(time.getTime() + config.lockSeconds * 1000)
          : null;
        attempt.updatedAt = time;
        await atStep('login.save_attempt', () => tx.saveAttempt(attempt));

        if (user) {
          user.failedLoginCount = attempt.failedLoginCount;
          user.lockedUntil = attempt.lockedUntil;
          user.updatedAt = time;
          await atStep('login.save_user', () => tx.saveLoginState(user));
        }

        if (!matches || !user) {
          return new AuthError(
            attempt.lockedUntil ? 429 : 401,
            LOGIN_MESSAGE,
            attempt.lockedUntil ? config.lockSeconds : undefined,
          );
        }

        const pair = await atStep('login.issue_tokens', () => tokens.issue(user.id, undefined, user.authVersion));
        await atStep('login.insert_refresh', () => tx.insertRefresh(pair.record));
        return {
          ...pair,
          user: {
            id: user.id,
            email: user.email,
            name: user.fullName,
            ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
            isEmailVerified: user.emailVerifiedAt !== null,
          },
        };
      }));

      if (result instanceof AuthError) throw result;
      return result;
    },

    async register(fullName: string, email: string, password: string) {
      const result = await repo.transaction(async tx => {
        const existing = await tx.findUser(email);
        if (existing) {
          return new AuthError(409, EMAIL_EXISTS_MESSAGE);
        }

        const passwordHash = await passwords.hash(password);
        if (!tx.createUser) {
          throw new Error('createUser is not implemented on transaction');
        }

        let user;
        try {
          user = await tx.createUser({ fullName, email, passwordHash, now: now() });
        } catch (error) {
          const pgCode = (error as { code?: string; cause?: { code?: string } }).code
            ?? (error as { cause?: { code?: string } }).cause?.code;
          if (pgCode === '23505') {
            return new AuthError(409, EMAIL_EXISTS_MESSAGE);
          }
          throw error;
        }

        const pair = await tokens.issue(user.id, undefined, user.authVersion);
        await tx.insertRefresh(pair.record);
        return {
          ...pair,
          user: {
            id: user.id,
            email: user.email,
            name: user.fullName,
            ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
            isEmailVerified: user.emailVerifiedAt !== null,
          },
        };
      });

      if (result instanceof AuthError) throw result;
      return result;
    },

    async refresh(raw: string) {
      const claims = await tokens.verify(raw, 'refresh').catch(() => { throw denied(); });
      const result = await repo.transaction(async tx => {
        const user = await tx.lockUser(claims.sub);
        if (!user || user.authVersion !== claims.auth_version) return denied();
        const record = await tx.findRefresh(claims.jti);
        const time = now();
        if (!record || record.userId !== claims.sub || record.tokenHash !== digest(raw)) return denied();
        if (record.usedAt) {
          await tx.revokeFamily(record.userId, record.familyId, time);
          return denied();
        }
        if (record.revokedAt || record.expiresAt <= time) return denied();

        const pair = await tokens.issue(record.userId, record.familyId, user.authVersion);
        await tx.useRefresh(record.id, time);
        await tx.insertRefresh(pair.record);
        return pair;
      });

      if (result instanceof AuthError) throw result;
      return result;
    },

    async logout(raw?: string) {
      if (!raw) return;
      const claims = await tokens.verify(raw, 'refresh').catch(() => null);
      if (!claims) return;
      await repo.transaction(async tx => {
        if (!await tx.lockUser(claims.sub)) return;
        const record = await tx.findRefresh(claims.jti);
        if (record && record.userId === claims.sub && record.tokenHash === digest(raw)) {
          await tx.revokeFamily(record.userId, record.familyId, now());
        }
      });
    },
  };
}
