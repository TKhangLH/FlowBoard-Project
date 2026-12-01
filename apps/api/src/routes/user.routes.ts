import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { extractClientId } from '../realtime/board-realtime.js';
import type { Repository, User } from '../repository.js';
import type { Passwords } from '../password.js';
import type { Tokens } from '../tokens.js';
import type { Config } from '../config.js';
import { PASSWORD_POLICY_MESSAGE, passwordSchema } from '../auth-validation.js';
import {
  AVATAR_INVALID_FORMAT_MESSAGE,
  AVATAR_TOO_LARGE_MESSAGE,
  AvatarValidationError,
  extractJsonAvatar,
  extractMultipartFile,
  validateAvatar,
} from '../users/avatar.js';
import {
  AvatarStorageError,
  DataUrlAvatarStorage,
  type AvatarStorage,
} from '../users/avatar-storage.js';

export const USER_PROFILE_MESSAGES = {
  NAME_EMPTY: 'Tên hiển thị không được để trống',
  NAME_TOO_LONG: 'Tên hiển thị tối đa 255 ký tự',
  UPDATED: 'Cập nhật hồ sơ thành công',
  OLD_PASSWORD_WRONG: 'Mật khẩu cũ không đúng',
  PASSWORD_MISMATCH: 'Mật khẩu mới và xác nhận mật khẩu không khớp',
  PASSWORD_CHANGED: 'Thay đổi mật khẩu thành công',
  AVATAR_UPLOADED: 'Tải ảnh đại diện thành công',
  USER_NOT_FOUND: 'Không tìm thấy tài khoản người dùng.',
} as const;

class UserProfileError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 404 | 500,
    message: string,
  ) {
    super(message);
    this.name = 'UserProfileError';
  }
}

const updateProfileSchema = z
  .object({
    fullName: z.string().optional(),
    name: z.string().optional(),
  })
  .strict();

const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, USER_PROFILE_MESSAGES.OLD_PASSWORD_WRONG),
    newPassword: z.string(),
    confirmPassword: z.string().optional(),
  })
  .strict();

function toProfileDto(user: User) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    name: user.fullName,
    avatarUrl: user.avatarUrl ?? null,
    isEmailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export interface UserRoutesOptions {
  repo: Repository;
  passwords: Passwords;
  tokens: Tokens;
  config: Config;
  now: () => Date;
  avatarStorage?: AvatarStorage;
}

export async function userRoutes(
  app: FastifyInstance,
  { repo, passwords, tokens, config, now, avatarStorage = new DataUrlAvatarStorage() }: UserRoutesOptions,
) {
  if (!app.hasDecorator('authenticate')) {
    throw new Error('User routes require existing authentication decorator');
  }

  const cookieOptions = {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/',
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  };

  const setRefresh = (reply: FastifyReply, raw: string) =>
    reply.setCookie('refresh_token', raw, {
      ...cookieOptions,
      maxAge: config.refreshTtl,
    });

  // Scoped parsers for avatar upload (multipart/form-data or raw file uploads up to 3MB).
  app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: 3 * 1024 * 1024 }, (_req, body, done) => {
    done(null, body);
  });
  for (const mediaType of ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf', 'application/octet-stream']) {
    app.addContentTypeParser(mediaType, { parseAs: 'buffer', bodyLimit: 3 * 1024 * 1024 }, (_req, body, done) => {
      done(null, body);
    });
  }

  app.setErrorHandler((error, request, reply) => {
    if (
      error instanceof AvatarValidationError
      || error instanceof UserProfileError
      || error instanceof AvatarStorageError
    ) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    const status = (error as { statusCode?: number; status?: number }).statusCode
      ?? (error as { status?: number }).status;
    if (status === 413 && request.url.includes('/avatar')) {
      return reply.code(400).send({ message: AVATAR_TOO_LARGE_MESSAGE });
    }
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ message: 'Yêu cầu không hợp lệ.' });
    }
    return reply.code(500).send({ message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.' });
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });

  // 1. Lấy thông tin hồ sơ cá nhân hiện tại
  app.get('/api/users/me', async (request, reply) => {
    const userId = request.userId;
    if (!userId) throw new UserProfileError(401, 'Yêu cầu đăng nhập.');

    const user = await repo.transaction(tx => tx.lockUser(userId));
    if (!user) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);

    return reply.code(200).send({ data: toProfileDto(user) });
  });

  // 2. Cập nhật tên hiển thị
  app.patch('/api/users/me', async (request, reply) => {
    const userId = request.userId;
    if (!userId) throw new UserProfileError(401, 'Yêu cầu đăng nhập.');

    const parsed = updateProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.NAME_EMPTY);
    }

    const rawName = parsed.data.fullName ?? parsed.data.name;
    if (typeof rawName !== 'string') {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.NAME_EMPTY);
    }
    const trimmed = rawName.trim();
    if (trimmed.length === 0) {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.NAME_EMPTY);
    }
    if (trimmed.length > 255) {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.NAME_TOO_LONG);
    }

    const updated = await repo.transaction(async tx => {
      const existing = await tx.lockUser(userId);
      if (!existing) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);
      if (!tx.updateProfile) {
        throw new Error('updateProfile is not implemented on transaction');
      }
      return tx.updateProfile(userId, { fullName: trimmed, now: now() });
    });

    if (!updated) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);

    return reply.code(200).send({
      message: USER_PROFILE_MESSAGES.UPDATED,
      data: toProfileDto(updated),
    });
  });

  // 3. Đổi mật khẩu
  async function handleChangePassword(
    request: { userId: string | null; body: unknown },
    reply: FastifyReply,
  ) {
    const userId = request.userId;
    if (!userId) throw new UserProfileError(401, 'Yêu cầu đăng nhập.');

    const parsed = changePasswordSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.OLD_PASSWORD_WRONG);
    }

    const { oldPassword, newPassword, confirmPassword } = parsed.data;

    if (confirmPassword !== undefined && confirmPassword !== newPassword) {
      throw new UserProfileError(400, USER_PROFILE_MESSAGES.PASSWORD_MISMATCH);
    }

    const passwordCheck = passwordSchema.safeParse(newPassword);
    if (!passwordCheck.success) {
      throw new UserProfileError(400, PASSWORD_POLICY_MESSAGE);
    }

    const result = await repo.transaction(async tx => {
      const user = await tx.lockUser(userId);
      if (!user) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);

      const matches = await passwords.verify(oldPassword, user.passwordHash ?? null);
      if (!matches) {
        throw new UserProfileError(400, USER_PROFILE_MESSAGES.OLD_PASSWORD_WRONG);
      }

      if (!tx.updatePassword) {
        throw new Error('updatePassword is not implemented on transaction');
      }

      const newHash = await passwords.hash(newPassword);
      const updated = await tx.updatePassword(userId, { passwordHash: newHash, now: now() });
      if (!updated) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);

      const pair = await tokens.issue(updated.id, undefined, updated.authVersion);
      await tx.insertRefresh(pair.record);
      return pair;
    });

    setRefresh(reply, result.refreshToken);
    return reply.code(200).send({
      message: USER_PROFILE_MESSAGES.PASSWORD_CHANGED,
      data: { accessToken: result.accessToken },
    });
  }

  app.patch('/api/users/me/password', handleChangePassword);
  app.post('/api/users/me/change-password', handleChangePassword);

  app.addHook('onResponse', async (request, reply) => {
    if (!request.userId || reply.statusCode !== 200 || request.routeOptions.url !== '/api/users/me/avatar'
      || (request.method !== 'POST' && request.method !== 'DELETE')) return;
    try {
      await app.boardRealtime?.publishMemberAvatarChange(request.userId, extractClientId(request.headers));
    } catch {
      request.log.warn('Could not publish member avatar change');
    }
  });

  // 4. Upload avatar (<= 2MB, JPG / PNG / WEBP)
  const drainAvatarCleanup = async (avatarUrl: string) => {
    if (!avatarStorage.isManagedUrl(avatarUrl)) return;
    if (repo.cleanupAvatars) {
      await repo.cleanupAvatars(url => avatarStorage.deleteByUrl(url), now(), 1, avatarUrl).catch(() => {});
      return;
    }
    await avatarStorage.deleteByUrl(avatarUrl).catch(() => {});
  };

  const cleanupOrScheduleUploadedAvatar = async (avatarUrl: string) => {
    if (!avatarStorage.isManagedUrl(avatarUrl)) return;
    try {
      await avatarStorage.deleteByUrl(avatarUrl);
    } catch {
      await repo.scheduleAvatarCleanup?.(avatarUrl, now()).catch(() => {});
    }
  };

  app.post('/api/users/me/avatar', { bodyLimit: 3 * 1024 * 1024 }, async (request, reply) => {
    const userId = request.userId;
    if (!userId) throw new UserProfileError(401, 'Yêu cầu đăng nhập.');

    const contentType = String(request.headers['content-type'] ?? '').toLowerCase();
    let extracted: { buffer: Buffer; declaredMime?: string };

    if (contentType.startsWith('multipart/form-data')) {
      if (!Buffer.isBuffer(request.body)) {
        throw new AvatarValidationError(400, AVATAR_INVALID_FORMAT_MESSAGE);
      }
      extracted = extractMultipartFile(String(request.headers['content-type']), request.body);
    } else if (Buffer.isBuffer(request.body)) {
      const mediaType = contentType.split(';')[0].trim();
      extracted = { buffer: request.body, declaredMime: mediaType || undefined };
    } else {
      extracted = extractJsonAvatar(request.body);
    }

    const validated = validateAvatar(extracted);
    const uploaded = await avatarStorage.upload({
      userId,
      buffer: validated.buffer,
      mimeType: validated.mimeType,
    });

    let previousAvatarUrl: string | null = null;
    let updated: User | undefined;
    try {
      updated = await repo.transaction(async tx => {
        const existing = await tx.lockUser(userId);
        if (!existing) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);
        if (!tx.updateProfile) {
          throw new Error('updateProfile is not implemented on transaction');
        }
        const time = now();
        previousAvatarUrl = existing.avatarUrl ?? null;
        const saved = await tx.updateProfile(userId, { avatarUrl: uploaded.url, now: time });
        if (saved && previousAvatarUrl && previousAvatarUrl !== uploaded.url && avatarStorage.isManagedUrl(previousAvatarUrl)) {
          await tx.enqueueAvatarCleanup?.(previousAvatarUrl, time);
        }
        return saved;
      });
    } catch (error) {
      await cleanupOrScheduleUploadedAvatar(uploaded.url);
      throw error;
    }

    if (!updated) {
      await cleanupOrScheduleUploadedAvatar(uploaded.url);
      throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);
    }

    if (previousAvatarUrl && previousAvatarUrl !== uploaded.url) {
      await drainAvatarCleanup(previousAvatarUrl);
    }

    return reply.code(200).send({
      message: USER_PROFILE_MESSAGES.AVATAR_UPLOADED,
      data: toProfileDto(updated),
    });
  });

  // 5. Xóa avatar hiện tại (tùy chọn tiện ích)
  app.delete('/api/users/me/avatar', async (request, reply) => {
    const userId = request.userId;
    if (!userId) throw new UserProfileError(401, 'Yêu cầu đăng nhập.');

    let previousAvatarUrl: string | null = null;
    const updated = await repo.transaction(async tx => {
      const existing = await tx.lockUser(userId);
      if (!existing) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);
      if (!tx.updateProfile) {
        throw new Error('updateProfile is not implemented on transaction');
      }
      const time = now();
      previousAvatarUrl = existing.avatarUrl ?? null;
      const saved = await tx.updateProfile(userId, { avatarUrl: null, now: time });
      if (saved && previousAvatarUrl && avatarStorage.isManagedUrl(previousAvatarUrl)) {
        await tx.enqueueAvatarCleanup?.(previousAvatarUrl, time);
      }
      return saved;
    });

    if (!updated) throw new UserProfileError(404, USER_PROFILE_MESSAGES.USER_NOT_FOUND);

    if (previousAvatarUrl) {
      await drainAvatarCleanup(previousAvatarUrl);
    }

    return reply.code(200).send({
      message: USER_PROFILE_MESSAGES.UPDATED,
      data: toProfileDto(updated),
    });
  });
}
