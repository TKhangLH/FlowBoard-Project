import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { buildApp } from '../src/app.js';
import { createPasswords } from '../src/password.js';
import { digest } from '../src/tokens.js';
import { renderEmail } from '../src/email/templates.js';
import { readEmailConfig } from '../src/email/config.js';
import type {
  EmailVerificationIssue,
  EmailVerificationRecord,
  EmailVerificationRepository,
} from '../src/email-verification/contracts.js';
import { createEmailVerificationRepository } from '../src/email-verification/repository.js';
import { config, MemoryRepository, origin } from './helpers.js';

let passwords: Awaited<ReturnType<typeof createPasswords>>;
const apps: FastifyInstance[] = [];

beforeAll(async () => {
  passwords = await createPasswords(config().argon2);
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map(app => app.close()));
});

class FakeEmailVerificationRepository implements EmailVerificationRepository {
  tokens = new Map<string, EmailVerificationRecord & { tokenHash: string }>();
  sent: Array<{ email: string; token: string; expiresAt: Date }> = [];
  quotas = new Map<string, { windowStart: number; count: number }>();

  constructor(private authRepo: MemoryRepository) {}

  async quota(identifierHash: string, now: Date): Promise<number> {
    const t = now.getTime();
    const current = this.quotas.get(identifierHash);
    if (!current || current.windowStart + 15 * 60 * 1000 <= t) {
      this.quotas.set(identifierHash, { windowStart: t, count: 1 });
      return 0;
    }
    current.count = Math.min(current.count + 1, 4);
    if (current.count <= 3) return 0;
    return Math.max(1, Math.ceil((current.windowStart + 15 * 60 * 1000 - t) / 1000));
  }

  async issue(email: string, command: EmailVerificationIssue): Promise<void> {
    const user = [...this.authRepo.users.values()].find(u => u.email === email);
    if (!user || user.emailVerifiedAt !== null) return;

    for (const record of this.tokens.values()) {
      if (record.userId === user.id && !record.usedAt && !record.revokedAt) {
        record.revokedAt = command.createdAt;
      }
    }

    this.tokens.set(command.tokenHash, {
      tokenHash: command.tokenHash,
      userId: user.id,
      expiresAt: command.expiresAt,
      usedAt: null,
      revokedAt: null,
    });
    this.sent.push({ email, token: command.token, expiresAt: command.expiresAt });
  }

  async find(tokenHash: string): Promise<EmailVerificationRecord | undefined> {
    return this.tokens.get(tokenHash);
  }

  async findUserEmail(userId: string): Promise<string | null> {
    return this.authRepo.users.get(userId)?.email ?? null;
  }

  async verify(tokenHash: string, userId: string, now: () => Date): Promise<boolean> {
    const user = this.authRepo.users.get(userId);
    const record = this.tokens.get(tokenHash);
    const time = now();
    if (!user || !record || record.userId !== userId || record.usedAt || record.revokedAt || record.expiresAt <= time) {
      return false;
    }
    user.emailVerifiedAt = user.emailVerifiedAt ?? time;
    user.updatedAt = time;
    record.usedAt = time;
    for (const other of this.tokens.values()) {
      if (other.userId === userId && !other.usedAt && !other.revokedAt) {
        other.revokedAt = time;
      }
    }
    return true;
  }
}

async function setupFixture() {
  const settings = config();
  const repo = new MemoryRepository();
  const emailVerificationRepo = new FakeEmailVerificationRepository(repo);
  let current = new Date('2026-11-19T00:00:00Z');
  const now = () => current;

  const app = await buildApp({
    config: settings,
    repo,
    emailVerificationRepo,
    passwords,
    now,
  });
  apps.push(app);

  return {
    app,
    repo,
    emailVerificationRepo,
    now,
    advanceSeconds: (sec: number) => {
      current = new Date(current.getTime() + sec * 1000);
    },
  };
}

describe('[PBI-044] Xác minh Email (Email Verification)', () => {
  it('Tự động gửi email xác minh khi đăng ký (hạn 10 phút) và xác minh thành công qua POST /api/auth/verify-email', async () => {
    const f = await setupFixture();

    const regRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'Nguyễn Văn A',
        email: 'verify@example.com',
        password: 'ValidPass@123',
        confirmPassword: 'ValidPass@123',
      },
    });
    expect(regRes.statusCode).toBe(201);
    expect(regRes.json().data.user.isEmailVerified).toBe(false);

    // Đã enqueue 1 token có hạn đúng 10 phút
    expect(f.emailVerificationRepo.sent).toHaveLength(1);
    const issued = f.emailVerificationRepo.sent[0];
    expect(issued.expiresAt.getTime() - f.now().getTime()).toBe(10 * 60 * 1000);
    // Chỉ lưu hash, không lưu raw token
    expect(f.emailVerificationRepo.tokens.has(digest(issued.token))).toBe(true);
    expect(f.emailVerificationRepo.tokens.has(issued.token)).toBe(false);

    // Template email chứa /verify-email?token=... và thông báo hạn 10 phút
    const mail = renderEmail(
      {
        type: 'verify_email',
        recipient: 'verify@example.com',
        token: issued.token,
        expiresAt: issued.expiresAt,
        idempotencyKey: 'verify_email:1',
      },
      'https://flowboard-staging.vercel.app',
    );
    expect(mail.actionUrl).toBe(`https://flowboard-staging.vercel.app/verify-email?token=${issued.token}`);
    expect(mail.text).toContain('10 phút');
    expect(mail.html).toContain('10 phút');

    // Gọi API xác minh email trước thời điểm hết hạn (9 phút 59 giây) -> vẫn hợp lệ
    f.advanceSeconds(10 * 60 - 1);
    const verifyRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: origin,
      payload: { token: issued.token },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.verified).toBe(true);

    const user = [...f.repo.users.values()].find(u => u.email === 'verify@example.com');
    expect(user?.emailVerifiedAt).not.toBeNull();

    // Dùng lại token lần thứ 2 -> thất bại 400 (single-use)
    const reuseRes = await f.app.inject({
      method: 'POST',
      url: '/auth/verify-email',
      headers: origin,
      payload: { token: issued.token },
    });
    expect(reuseRes.statusCode).toBe(400);
  });

  it('Từ chối token hết hạn sau 10 phút hoặc sai định dạng', async () => {
    const f = await setupFixture();
    await f.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'User Expired',
        email: 'expired@example.com',
        password: 'ValidPass@123',
      },
    });
    const issued = f.emailVerificationRepo.sent[0];

    // Qua 10 phút + 1 giây
    f.advanceSeconds(10 * 60 + 1);
    const expiredRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: origin,
      payload: { token: issued.token },
    });
    expect(expiredRes.statusCode).toBe(400);

    const badFormatRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: origin,
      payload: { token: 'invalid-token' },
    });
    expect(badFormatRes.statusCode).toBe(400);
  });

  it('POST /api/auth/resend-verification hỗ trợ gửi lại (kể cả bằng Bearer token), vô hiệu hóa token cũ và áp dụng rate limit 429', async () => {
    const f = await setupFixture();
    const regRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: origin,
      payload: {
        fullName: 'User Resend',
        email: 'resend@example.com',
        password: 'ValidPass@123',
      },
    });
    const accessToken = regRes.json().data.accessToken as string;
    const firstToken = f.emailVerificationRepo.sent[0].token;

    // Gửi lại bằng Bearer token (không cần body email) -> token cũ bị thu hồi, cấp token mới
    const resend1 = await f.app.inject({
      method: 'POST',
      url: '/api/auth/resend-verification',
      headers: { ...origin, authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      payload: {},
    });
    expect(resend1.statusCode).toBe(200);
    expect(f.emailVerificationRepo.sent).toHaveLength(2);
    const secondToken = f.emailVerificationRepo.sent[1].token;
    expect(secondToken).not.toBe(firstToken);

    // Token cũ không còn dùng được
    const oldUse = await f.app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: origin,
      payload: { token: firstToken },
    });
    expect(oldUse.statusCode).toBe(400);

    // Gửi lần 2, 3 thành công -> lần 4 trong 15 phút bị 429 + Retry-After
    const resend2 = await f.app.inject({
      method: 'POST',
      url: '/auth/resend-verification',
      headers: origin,
      payload: { email: 'resend@example.com' },
    });
    const resend3 = await f.app.inject({
      method: 'POST',
      url: '/auth/resend-verification',
      headers: origin,
      payload: { email: 'resend@example.com' },
    });
    const resend4 = await f.app.inject({
      method: 'POST',
      url: '/auth/resend-verification',
      headers: origin,
      payload: { email: 'resend@example.com' },
    });
    expect(resend2.statusCode).toBe(200);
    expect(resend3.statusCode).toBe(200);
    expect(resend4.statusCode).toBe(429);
    expect(Number(resend4.headers['retry-after'])).toBeGreaterThan(0);

    // Token mới nhất vẫn verify thành công
    const verifyRes = await f.app.inject({
      method: 'POST',
      url: '/api/auth/verify-email',
      headers: origin,
      payload: { token: f.emailVerificationRepo.sent[f.emailVerificationRepo.sent.length - 1].token },
    });
    expect(verifyRes.statusCode).toBe(200);
  });

  it('EmailVerificationRepository Postgres thực thi transaction cập nhật email_verified_at và khóa token', async () => {
    const emailCfg = readEmailConfig({
      NODE_ENV: 'test',
      EMAIL_ENV: 'local',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '1025',
      MAIL_FROM: 'noreply@flowboard.local',
      EMAIL_APP_URL: 'http://localhost:5173',
      EMAIL_PAYLOAD_KEY: Buffer.alloc(32, 7).toString('base64'),
    });
    const client = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('SELECT id FROM users')) return { rowCount: 1, rows: [{ id: 'u1' }] };
        if (sql.includes('SELECT used_at, revoked_at, expires_at')) {
          return {
            rows: [
              {
                used_at: null,
                revoked_at: null,
                expires_at: new Date('2026-11-20T00:00:00Z'),
              },
            ],
          };
        }
        return { rows: [], rowCount: 1 };
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const repo = createEmailVerificationRepository(
      { connect: vi.fn(async () => client), query: vi.fn() } as unknown as Pool,
      emailCfg,
    );
    const ok = await repo.verify('hash-abc', 'u1', () => new Date('2026-11-19T12:00:00Z'));
    expect(ok).toBe(true);
    const calls = vi.mocked(client.query).mock.calls.map(c => String(c[0]));
    expect(calls.some(s => s.includes('UPDATE users SET email_verified_at'))).toBe(true);
    expect(calls.some(s => s.includes('UPDATE email_verification_tokens SET used_at'))).toBe(true);
  });
});
