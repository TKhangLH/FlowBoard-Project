import Fastify from 'fastify';
import { searchRoutes } from './search/routes.js';
import type { SearchRepository } from './search/contracts.js';
import { attachmentRoutes, localAttachmentRoutes } from './attachments/routes.js';
import type { AttachmentService } from './attachments/service.js';
import type { LocalStorageProvider } from './attachments/storage.js';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { z } from 'zod';
import { AuthError, createAuth } from './auth.js';
import { createGoogleVerifier, type GoogleVerifier } from './google-auth.js';
import type { Config } from './config.js';
import type { EmailVerificationRepository } from './email-verification/contracts.js';
import { emailVerificationRoutes } from './email-verification/routes.js';
import { createEmailVerification } from './email-verification/service.js';
import type { EmailNotificationService } from './email-notifications/contracts.js';
import { emailNotificationRoutes } from './email-notifications/routes.js';
import type { InAppNotificationService } from './notifications/contracts.js';
import { notificationRoutes } from './notifications/routes.js';
import type { PushNotificationService } from './push/contracts.js';
import { pushInstallationRoutes } from './push/routes.js';
import { createPasswords } from './password.js';
import type { Passwords } from './password.js';
import type { Repository, WorkspaceRepository } from './repository.js';
import type { BoardRepository } from './boards/board.repository.js';
import { workspaceRoutes } from './routes/workspace.routes.js';
import { boardRoutes } from './routes/board.routes.js';
import { userRoutes } from './routes/user.routes.js';
import type { AvatarStorage } from './users/avatar-storage.js';
import { registerMemberRoutes } from './authorization/memberApi.js';
import type { BoardOperationsRepository } from './authorization/operations.js';
import type { CardCreateRepository, CardKeyAllocator } from './cards/card.contracts.js';
import { createFractionalCardKeyAllocator } from './cards/card.allocator.js';
import { createCardService } from './cards/card.service.js';
import { cardRoutes, type CardRoutesOptions } from './cards/card.routes.js';
import type { CardAssigneeRepository, CardAssigneeService } from './cards/card.assignees.contracts.js';
import { createCardAssigneeService } from './cards/card.assignees.service.js';
import { cardAssigneeRoutes } from './cards/card.assignees.routes.js';
import type { ListRepository, BoardAuthorization } from './repositories/list.repository.js';
import { createListService } from './services/list.service.js';
import { listRoutes } from './routes/list.routes.js';
import type { LabelRepository } from './labels/label.contracts.js';
import { createLabelService } from './labels/label.service.js';
import { labelRoutes } from './labels/label.routes.js';
import type { ChecklistRepository, ChecklistService } from './checklists/checklist.contracts.js';
import { createChecklistService } from './checklists/checklist.service.js';
import { checklistRoutes } from './checklists/checklist.routes.js';
import type { ActivityRepository } from './activities/activity.contracts.js';
import { createActivityService } from './activities/activity.service.js';
import { activityRoutes } from './activities/activity.routes.js';
import type { CommentRepository, CommentService } from './comments/comment.contracts.js';
import { createCommentService } from './comments/comment.service.js';
import { commentRoutes } from './comments/comment.routes.js';
import type { BoardRoleReader } from './authorization/contracts.js';
import { createTokens } from './tokens.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { safeFailure } from './diagnostics.js';
import { normalizeApiResponse } from './api-response.js';
import { createCardEventHub, type CardEventHub } from './realtime/card-events.js';
import { boardEventRoutes, BOARD_EVENTS_PATH } from './realtime/board-events.routes.js';
import {
  createBoardRealtimeHub,
  type BoardRealtimeHub,
  type BoardResourceLookup,
} from './realtime/board-realtime.js';
import { attachWebSocketGateway } from './realtime/ws-gateway.js';
import { invitationRoutes } from './invitations/routes.js';
import type { InvitationService } from './invitations/service.js';
import { emailSchema, passwordSchema, PASSWORD_POLICY_MESSAGE } from './auth-validation.js';
import type { PasswordResetRepository } from './password-reset/contracts.js';
import { createPasswordReset } from './password-reset/service.js';
import { passwordResetRoutes } from './password-reset/routes.js';
import type { BoardViewConfigRepository } from './boards/view-configs.contracts.js';
import { boardViewsRoutes } from './routes/board-views.routes.js';

declare module 'fastify' {
  interface FastifyRequest { userId: string | null }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    cardEvents: CardEventHub;
    boardRealtime: BoardRealtimeHub;
  }
}
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
}).strict();

const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Vui lòng nhập tên đầy đủ.').max(255).optional(),
  name: z.string().trim().min(1, 'Vui lòng nhập tên đầy đủ.').max(255).optional(),
  email: emailSchema,
  password: passwordSchema,
  confirmPassword: z.string().optional(),
}).strict().superRefine((data, ctx) => {
  const resolvedName = data.fullName ?? data.name;
  if (!resolvedName) {
    ctx.addIssue({ code: 'custom', path: ['fullName'], message: 'Vui lòng nhập tên đầy đủ.' });
  }
  if (data.confirmPassword !== undefined && data.confirmPassword !== data.password) {
    ctx.addIssue({ code: 'custom', path: ['confirmPassword'], message: 'Mật khẩu xác nhận không khớp.' });
  }
});

export async function buildApp(options: {
  searchRepo?: SearchRepository;
  attachmentService?: AttachmentService;
  localAttachmentStorage?: LocalStorageProvider;
  avatarStorage?: AvatarStorage;
  config: Config;
  repo: Repository;
  googleVerifier?: GoogleVerifier;
  invitationService?: InvitationService;
  passwordResetRepo?: PasswordResetRepository;
  emailVerificationRepo?: EmailVerificationRepository;
  emailNotificationService?: EmailNotificationService;
  inAppNotificationService?: InAppNotificationService;
  pushNotificationService?: PushNotificationService;
  boardRealtime?: BoardRealtimeHub;
  workspaceRepo?: WorkspaceRepository;
  boardRepo?: BoardRepository;
  boardViewConfigRepo?: BoardViewConfigRepository;
  boardOperationsRepo?: BoardOperationsRepository;
  cardRepo?: CardCreateRepository<string>;
  readCards?: CardRoutesOptions['readCards'];
  readArchivedItems?: CardRoutesOptions['readArchivedItems'];
  cardAllocator?: CardKeyAllocator<string>;
  cardService?: CardRoutesOptions['service'];
  listService?: ReturnType<typeof createListService>;
  listRepo?: ListRepository;
  boardAuthorization?: BoardAuthorization;
  cardAssigneeRepo?: CardAssigneeRepository;
  cardAssigneeService?: CardAssigneeService;
  boardListCardFixtures?: true;
  labelRepo?: LabelRepository;
  labelService?: ReturnType<typeof createLabelService>;
  boardRoleReader?: BoardRoleReader;
  boardResourceLookup?: BoardResourceLookup;
  wsPingIntervalMs?: number;
  wsRequireOrigin?: boolean;
  checklistRepo?: ChecklistRepository;
  checklistService?: ChecklistService;
  activityRepo?: ActivityRepository;
  activityService?: ReturnType<typeof createActivityService>;
  commentRepo?: CommentRepository;
  commentService?: CommentService;
  now?: () => Date;
  passwords?: Passwords;
  checkDatabase?: () => Promise<void>;
  logger?: boolean;
  logStream?: { write(line: string): void };
}) {
  const { config, repo } = options;
  const googleVerifier = config.googleClientId
    ? options.googleVerifier ?? createGoogleVerifier(config.googleClientId)
    : undefined;
  const now = options.now ?? (() => new Date());
  const cardEvents = createCardEventHub();
  const boardRealtime = options.boardRealtime ?? createBoardRealtimeHub(now, options.boardResourceLookup);
  const app = Fastify({
    // Local signed capabilities include a bounded filename and signature in one path parameter.
    routerOptions: { maxParamLength: 2048 },
    bodyLimit: 16384,
    logger: options.logger ? {
      ...(options.logStream ? { stream: options.logStream } : {}),
      serializers: {
        req: request => ({ id: request.id, method: request.method }),
        res: response => ({ statusCode: response.statusCode }),
        err: () => ({ type: 'Error', message: 'Request failed', stack: '[withheld]' }),
      },
    } : false,
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if ((!request.url.startsWith('/api/') && !request.url.startsWith('/auth/') && request.url !== '/health') || request.method === 'OPTIONS') {
      return payload;
    }

    const statusCode = reply.statusCode;
    const contentType = reply.getHeader('content-type');
    if (request.method === 'GET' && request.routeOptions.url === BOARD_EVENTS_PATH
      && statusCode === 200 && typeof contentType === 'string'
      && contentType.split(';')[0].trim() === 'text/event-stream') return payload;
    let body: unknown = null;
    if (statusCode !== 204) {
      if (payload != null && payload !== '') {
        body = typeof contentType === 'string' && contentType.includes('application/json')
          ? JSON.parse(payload.toString())
          : payload.toString();
      }
    }

    const normalized = normalizeApiResponse(statusCode, body);
    reply.code(normalized.statusCode);
    reply.header('content-type', 'application/json; charset=utf-8');
    return JSON.stringify(normalized.body);
  });

  await app.register(cookie);
  if (options.localAttachmentStorage) app.register(localAttachmentRoutes, { storage: options.localAttachmentStorage });
  if (options.attachmentService) app.register(attachmentRoutes, { service: options.attachmentService });
  await app.register(cors, {
    origin: config.origins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Client-Id', 'X-Socket-Id'],
    exposedHeaders: ['Retry-After'],
  });

  app.decorateRequest('userId', null);
  const tokens = createTokens(config, now);
  const passwords = options.passwords ?? await createPasswords(config.argon2);
  const auth = createAuth(
    repo,
    passwords,
    tokens,
    config,
    now,
  );
  const cookieOptions = {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path: '/',
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  };
  const setRefresh = (reply: FastifyReply, raw: string) => reply.setCookie('refresh_token', raw, {
    ...cookieOptions,
    maxAge: config.refreshTtl,
  });

  async function verifyAccessToken(raw: string) {
    const claims = await tokens.verify(raw, 'access').catch(() => null);
    return claims && await repo.userExists(claims.sub, claims.auth_version) ? claims : null;
  }
  async function verifySession(request: FastifyRequest) {
    const raw = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    return raw ? verifyAccessToken(raw) : null;
  }
  app.decorate('cardEvents', cardEvents);
  app.decorate('boardRealtime', boardRealtime);
  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    const claims = await verifySession(request);
    if (!claims) {
      reply.code(401).send({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
      return;
    }
    request.userId = claims.sub;
  });

  if (options.searchRepo) app.register(searchRoutes, { repo: options.searchRepo });

  if (options.boardRoleReader) {
    app.register(boardEventRoutes, { hub: cardEvents, roles: options.boardRoleReader, verifySession, now });
    attachWebSocketGateway(app, {
      hub: boardRealtime,
      roles: options.boardRoleReader,
      origins: config.origins,
      verifyAccessToken,
      now,
      pingIntervalMs: options.wsPingIntervalMs,
      requireOrigin: options.wsRequireOrigin,
    });
  }

  if (options.workspaceRepo) {
    app.register(workspaceRoutes, { repo: options.workspaceRepo });
  }

  if (options.invitationService) {
    app.register(invitationRoutes, {
      service: options.invitationService,
      inAppNotifications: options.inAppNotificationService,
    });
  }

  if (options.boardRepo) {
    app.register(boardRoutes, { repo: options.boardRepo, workspaceRepo: options.workspaceRepo! });
  }

  app.register(userRoutes, {
    repo,
    passwords,
    tokens,
    config,
    now,
    avatarStorage: options.avatarStorage,
  });

  if (options.emailNotificationService) {
    app.register(emailNotificationRoutes, { service: options.emailNotificationService });
  }

  if (options.inAppNotificationService) {
    app.register(notificationRoutes, { service: options.inAppNotificationService });
  }
  if (options.pushNotificationService) {
    app.register(pushInstallationRoutes, { service: options.pushNotificationService });
  }
  if (options.boardViewConfigRepo) {
    app.register(boardViewsRoutes, { repo: options.boardViewConfigRepo, roles: options.boardRoleReader });
  }

  if (options.boardOperationsRepo) {
    app.register(registerMemberRoutes, {
      repo: options.boardOperationsRepo,
      listCardFixtures: options.boardListCardFixtures,
      boardRealtime,
      ...(options.boardRepo ? {} : { boardEndpoints: true }),
    });
  }

  const activityService = options.activityService ?? (options.activityRepo ? createActivityService(options.activityRepo, options.boardRoleReader) : undefined);
  if (activityService) {
    app.register(activityRoutes, { service: activityService });
  }

  if (options.cardRepo || options.cardService) {
    const cardService = options.cardService ?? createCardService(options.cardRepo!, options.cardAllocator ?? createFractionalCardKeyAllocator(), cardEvents);
    app.register(cardRoutes, {
      service: cardService,
      activityService,
      boardRealtime,
      readCards: options.readCards,
      readArchivedItems: options.readArchivedItems,
    });
  }

  if (options.cardAssigneeRepo || options.cardAssigneeService) {
    const cardAssigneeService = options.cardAssigneeService ?? createCardAssigneeService(options.cardAssigneeRepo!);
    app.register(cardAssigneeRoutes, {
      service: cardAssigneeService,
      emailNotificationService: options.emailNotificationService,
    });
  }

  if (options.listService) {
    app.register(listRoutes, { service: options.listService, boardRealtime });
  } else if (options.listRepo && options.boardAuthorization) {
    const listService = createListService(options.listRepo, options.boardAuthorization);
    app.register(listRoutes, { service: listService, boardRealtime });
  }

  if (options.labelService) {
    app.register(labelRoutes, { service: options.labelService });
  } else if (options.labelRepo && options.boardRoleReader) {
    const labelService = createLabelService(options.labelRepo, options.boardRoleReader);
    app.register(labelRoutes, { service: labelService });
  }

  if (options.checklistService) {
    app.register(checklistRoutes, { service: options.checklistService });
  } else if (options.checklistRepo) {
    const service = createChecklistService(options.checklistRepo);
    app.register(checklistRoutes, { service });
  }

  if (options.commentService) {
    app.register(commentRoutes, {
      service: options.commentService,
      emailNotificationService: options.emailNotificationService,
      boardRealtime,
    });
  } else if (options.commentRepo) {
    const service = createCommentService(options.commentRepo);
    app.register(commentRoutes, {
      service,
      emailNotificationService: options.emailNotificationService,
      boardRealtime,
    });
  }

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AuthError) {
      if (error.retryAfter) reply.header('Retry-After', String(error.retryAfter));
      if (error.status === 401 && request.routeOptions.url === '/api/auth/refresh') {
        reply.clearCookie('refresh_token', cookieOptions);
      }
      return reply.code(error.status).send({ message: error.message });
    }

    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ message: 'Yêu cầu không hợp lệ.' });
    }
    request.log.error({ event: 'request_failed', requestId: request.id, ...safeFailure(error) }, 'Request failed');
    return reply.code(503).send({ message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.' });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ message: 'Không tìm thấy API.' }));
  if (options.passwordResetRepo) {
    const service = createPasswordReset(options.passwordResetRepo, passwords, now,
      event => app.log.error({ event }, 'Password reset issue failed'));
    for (const prefix of ['/api/auth', '/auth']) {
      app.register(passwordResetRoutes, { prefix, service, origins: config.origins,
        clearRefresh: reply => { reply.clearCookie('refresh_token', cookieOptions); } });
    }
  }
  const emailVerification = options.emailVerificationRepo
    ? createEmailVerification(options.emailVerificationRepo, now,
      (event, failure) => {
        const details = { event, ...failure };
        if (event === 'email_verification_verify_rejected') {
          app.log.warn(details, 'Email verification token rejected');
        } else {
          app.log.error(details, 'Email verification operation failed');
        }
      })
    : undefined;
  if (emailVerification) {
    for (const prefix of ['/api/auth', '/auth']) {
      app.register(emailVerificationRoutes, {
        prefix,
        service: emailVerification,
        origins: config.origins,
        resolveAuthenticatedUserId: async request => (await verifySession(request))?.sub ?? null,
      });
    }
  }
  app.get('/health', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (options.checkDatabase) {
      try {
        await options.checkDatabase();
      } catch (error) {
        request.log.warn(
          { event: 'health_check_failed', requestId: request.id, ...safeFailure(error, 'health.database') },
          'Database health check failed (details withheld)',
        );
        return reply.code(503).send({
          code: 'DATABASE_UNAVAILABLE',
          message: 'Không thể kết nối cơ sở dữ liệu.',
        });
      }
    }
    return { status: 'FlowBoard API is running' };
  });

  app.get('/api/auth/google/config', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { clientId: config.googleClientId ?? null };
  });

  app.register(async routes => {
    routes.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const origin = request.headers.origin;
      if (origin ? !config.origins.includes(origin) : request.method !== 'GET') {
        throw new AuthError(403, 'Nguồn yêu cầu không được phép.');
      }
      if (request.method === 'POST'
        && ['/api/auth/login', '/api/auth/register', '/api/auth/google', '/api/auth/google/link'].includes(request.routeOptions.url ?? '')
        && !request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
        throw new AuthError(415, 'Yêu cầu phải dùng application/json.');
      }
    });

    routes.post('/register', async (request, reply) => {
      const parsed = registerSchema.safeParse(request.body);
      if (!parsed.success) {
        const emailIssue = parsed.error.issues.find(issue => issue.path[0] === 'email');
        if (emailIssue) {
          throw new AuthError(400, 'Vui lòng nhập email hợp lệ.');
        }
        const passwordIssue = parsed.error.issues.find(issue => issue.path[0] === 'password');
        if (passwordIssue) {
          throw new AuthError(400, PASSWORD_POLICY_MESSAGE);
        }
        const confirmIssue = parsed.error.issues.find(issue => issue.path[0] === 'confirmPassword');
        if (confirmIssue) {
          throw new AuthError(400, 'Mật khẩu xác nhận không khớp.');
        }
        const nameIssue = parsed.error.issues.find(issue => issue.path[0] === 'fullName' || issue.path[0] === 'name');
        if (nameIssue) {
          throw new AuthError(400, 'Vui lòng nhập tên đầy đủ.');
        }
        throw new AuthError(400, 'Dữ liệu đăng ký không hợp lệ.');
      }

      const fullName = (parsed.data.fullName ?? parsed.data.name)!;
      const session = await auth.register(fullName, parsed.data.email, parsed.data.password);
      if (emailVerification) {
        await emailVerification.sendOnRegister(session.user.email);
      }
      setRefresh(reply, session.refreshToken);
      return reply.code(201).send({ user: session.user, accessToken: session.accessToken });
    });

    routes.post('/login', async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AuthError(
          400,
          parsed.error.issues.some(issue => issue.path[0] === 'email')
            ? 'Vui lòng nhập email hợp lệ.'
            : 'Email hoặc mật khẩu không hợp lệ.',
        );
      }
      const session = await auth.login(parsed.data.email, parsed.data.password);
      setRefresh(reply, session.refreshToken);
      return { user: session.user, accessToken: session.accessToken };
    });

    if (googleVerifier) {
      const googleBody = z.object({ credential: z.string().min(1).max(12000) }).strict();
      const requireGoogleSession = async (request: FastifyRequest) => {
        const session = await verifySession(request);
        if (!session) throw new AuthError(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
        return session;
      };
      const verifyGoogleBody = async (body: unknown, invalidCredentialStatus: 400 | 401) => {
        const parsed = googleBody.safeParse(body);
        if (!parsed.success) throw new AuthError(400, 'Dữ liệu đăng nhập Google không hợp lệ.');
        return googleVerifier(parsed.data.credential).catch(() => {
          throw new AuthError(invalidCredentialStatus, 'Không thể xác thực với Google. Vui lòng thử lại.');
        });
      };

      routes.post('/google', async (request, reply) => {
        const session = await auth.loginWithGoogle(await verifyGoogleBody(request.body, 401));
        setRefresh(reply, session.refreshToken);
        return { user: session.user, accessToken: session.accessToken };
      });

      routes.get('/google/link', async request => auth.getGoogleLink(await requireGoogleSession(request)));

      routes.post('/google/link', async request => {
        const session = await requireGoogleSession(request);
        return auth.linkGoogle(await verifyGoogleBody(request.body, 400), session);
      });

      routes.delete('/google/link', async request => auth.unlinkGoogle(await requireGoogleSession(request)));
    }

    routes.post('/refresh', async (request, reply) => {
      if (!request.cookies.refresh_token) {
        throw new AuthError(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      const session = await auth.refresh(request.cookies.refresh_token);
      setRefresh(reply, session.refreshToken);
      return { accessToken: session.accessToken };
    });

    routes.post('/logout', async (request, reply) => {
      await auth.logout(request.cookies.refresh_token);
      reply.clearCookie('refresh_token', cookieOptions);
      return reply.code(200).send({ data: null, message: 'Đăng xuất thành công.' });
    });
  }, { prefix: '/api/auth' });

  return app;
}
