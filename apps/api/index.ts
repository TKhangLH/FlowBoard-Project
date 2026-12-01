import { createPostgresBoardViewConfigRepository } from './src/boards/view-configs.repository.js';
import { startPostgresRealtime } from './src/realtime/postgres-realtime.js';
import pg from 'pg';
import { assertSearchDatabaseReady, createSearchRepository } from './src/search/repository.js';
import { createAttachmentRepository } from './src/attachments/repository.js';
import { createAttachmentService } from './src/attachments/service.js';
import { LocalStorageProvider, SupabaseStorageProvider, readStorageConfig } from './src/attachments/storage.js';
import { DataUrlAvatarStorage, SupabaseAvatarStorage, readAvatarStorageConfig } from './src/users/avatar-storage.js';
import { attachAvatarCleanup } from './src/users/avatar-cleanup-runtime.js';
import { attachAttachmentCleanup } from './src/attachments/runtime.js';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { buildApp } from './src/app.js';
import { readConfig } from './src/config.js';
import { createDatabaseHealthCheck } from './src/health.js';
import { createDatabase } from './src/db/db.js';
import { createRepository } from './src/db/repository.js';
import { createWorkspaceRepository } from './src/repository.js';
import { createBoardRepository } from './src/boards/board.repository.js';
import { createBoardOperationsRepository } from './src/authorization/operations.repository.js';
import { createDbBoardReaders } from './src/authorization/repository.js';
import { createCardPostgresRepository } from './src/cards/card.repository.js';
import { createArchivedItemsReader, createCardListReader } from './src/cards/card-list.js';
import { createCardAssigneePostgresRepository } from './src/cards/card.assignees.repository.js';
import { createFractionalCardKeyAllocator } from './src/cards/card.allocator.js';
import { createListPostgresRepository, createListBoardAuthorization } from './src/repositories/list.postgres.repository.js';
import { createListService } from './src/services/list.service.js';
import { createLabelRepository } from './src/labels/label.repository.js';
import { createChecklistPostgresRepository } from './src/checklists/checklist.repository.js';
import { createActivityRepository } from './src/activities/activity.repository.js';
import { createCommentPostgresRepository } from './src/comments/comment.repository.js';
import { startAttemptCleanup } from './src/attempt-cleanup.js';
import { readEmailConfig } from './src/email/config.js';
import { createEmailQueue } from './src/email/queue.js';
import { createEmailService } from './src/email/service.js';
import { attachEmailRuntime } from './src/email/runtime.js';
import { createInvitationService } from './src/invitations/service.js';
import { createPasswordResetRepository } from './src/password-reset/repository.js';
import { startPasswordResetCleanup } from './src/password-reset/cleanup.js';
import { createEmailVerificationRepository } from './src/email-verification/repository.js';
import { createEmailNotificationRepository } from './src/email-notifications/repository.js';
import { createEmailNotificationService } from './src/email-notifications/service.js';
import { createInAppNotificationRepository } from './src/notifications/repository.js';
import { createInAppNotificationService } from './src/notifications/service.js';
import { createPushInstallationsRepository } from './src/push/repository.js';
import { createPushNotificationService } from './src/push/service.js';
import { createFirebaseAdminPushSender } from './src/push/firebase-admin.js';
import { createNotificationLifecycle } from './src/notifications/lifecycle.js';
import { startDueSoonNotificationJob } from './src/notifications/due-soon-job.js';
import { createBoardRealtimeHub, createDbBoardResourceLookup } from './src/realtime/board-realtime.js';

loadEnv({ path: resolve(process.cwd(), '.env') });
loadEnv({ path: resolve(process.cwd(), '../../.env') });

async function start() {
  const config = readConfig(process.env);
  const emailConfig = readEmailConfig(process.env);
  const storageConfig = readStorageConfig(process.env);
  const attachmentStorage = storageConfig.provider === 'local'
    ? new LocalStorageProvider(storageConfig.directory, storageConfig.baseUrl)
    : new SupabaseStorageProvider(storageConfig.supabaseUrl!, storageConfig.serviceRoleKey!, storageConfig.bucket!);
  if (attachmentStorage instanceof SupabaseStorageProvider) await attachmentStorage.initialize();
  const avatarStorageConfig = readAvatarStorageConfig(process.env);
  const avatarStorage = avatarStorageConfig.provider === 'supabase'
    ? new SupabaseAvatarStorage(avatarStorageConfig.supabaseUrl!, avatarStorageConfig.serviceRoleKey!, avatarStorageConfig.bucket)
    : new DataUrlAvatarStorage();
  if (avatarStorage instanceof SupabaseAvatarStorage) await avatarStorage.initialize();
  const pool = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
  pool.on('error', () => console.error('Database connection failed (details withheld)'));
  try {
    await assertSearchDatabaseReady(pool);
    const repo = createRepository(pool);
    const attachmentService = createAttachmentService(createAttachmentRepository(pool), attachmentStorage, storageConfig.allowedMimes,
      () => console.error('Attachment storage cleanup deferred; retry scheduled (details withheld)'));
    const workspaceRepo = createWorkspaceRepository(createDatabase(pool));
    const boardRepo = createBoardRepository(createDatabase(pool));
    const boardOperationsRepo = createBoardOperationsRepository(pool);
    const dbReaders = createDbBoardReaders(pool);
    const cardRepo = createCardPostgresRepository(pool);
    const cardAllocator = createFractionalCardKeyAllocator();
    const listRepo = createListPostgresRepository(pool);
    const listAuth = createListBoardAuthorization();
    const listService = createListService(listRepo, listAuth);
    const labelRepo = createLabelRepository(createDatabase(pool));
    const checklistRepo = createChecklistPostgresRepository(pool);
    const activityRepo = createActivityRepository(pool);
    const emailNotificationRepo = createEmailNotificationRepository(pool);
    const notificationEmailService = createEmailService(createEmailQueue(pool, emailConfig), emailConfig);
    const boardResourceLookup = createDbBoardResourceLookup(pool);
    const boardRealtime = createBoardRealtimeHub(undefined, boardResourceLookup);
    const notificationLifecycle = createNotificationLifecycle(boardRealtime);
    const cardAssigneeRepo = createCardAssigneePostgresRepository(pool, notificationLifecycle);
    const commentRepo = createCommentPostgresRepository(pool, notificationLifecycle);
    const inAppNotificationRepo = createInAppNotificationRepository(pool);
    const pushInstallationsRepo = createPushInstallationsRepository(pool);
    const firebaseProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
    const pushNotificationService = createPushNotificationService({
      repo: pushInstallationsRepo,
      ...(firebaseProjectId ? { sender: createFirebaseAdminPushSender(firebaseProjectId) } : {}),
      log: event => console.error(event),
    });
    const inAppNotificationService = createInAppNotificationService({
      repo: inAppNotificationRepo,
      emailService: notificationEmailService,
      realtimePublisher: boardRealtime,
      pushNotifications: pushNotificationService,
    });
    const emailNotificationService = createEmailNotificationService({
      repo: emailNotificationRepo,
      emailService: notificationEmailService,
      inAppNotifications: inAppNotificationService,
    });
    const app = await buildApp({
      searchRepo: createSearchRepository(pool),
      config,
      attachmentService,
      localAttachmentStorage: attachmentStorage instanceof LocalStorageProvider ? attachmentStorage : undefined,
      avatarStorage,
      repo,
      invitationService: createInvitationService(pool, emailConfig),
      passwordResetRepo: createPasswordResetRepository(pool, emailConfig),
      emailVerificationRepo: createEmailVerificationRepository(pool, emailConfig),
      emailNotificationService,
      inAppNotificationService,
      pushNotificationService,
      boardRealtime,
      workspaceRepo,
      boardRepo,
      boardOperationsRepo,
      boardViewConfigRepo: createPostgresBoardViewConfigRepository(pool),
      cardRepo,
      readCards: createCardListReader(pool),
      readArchivedItems: createArchivedItemsReader(pool),
      cardAllocator,
      cardAssigneeRepo,
      listService,
      labelRepo,
      checklistRepo,
      activityRepo,
      commentRepo,
      boardRoleReader: dbReaders.roles,
      boardResourceLookup,
      checkDatabase: createDatabaseHealthCheck(pool),
      logger: true,
    });
    let cleanup: ReturnType<typeof startAttemptCleanup> | undefined;
    let resetCleanup: ReturnType<typeof startPasswordResetCleanup> | undefined;
    let dueSoonJob: ReturnType<typeof startDueSoonNotificationJob> | undefined;
    let stopRealtime: (() => Promise<void>) | undefined;
    app.addHook('onListen', async () => {
      stopRealtime = startPostgresRealtime(boardRealtime, pool, () => new pg.Client({
        connectionString: process.env.REALTIME_DATABASE_URL?.trim() || config.databaseUrl,
        connectionTimeoutMillis: 5000,
      }), () => app.log.warn('Realtime PostgreSQL transport unavailable'));
      resetCleanup = startPasswordResetCleanup(pool,
        event => app.log.error({ event }, 'Password reset cleanup failed'));
      dueSoonJob = startDueSoonNotificationJob(inAppNotificationService,
        event => app.log.error({ event }, 'Due soon notification check failed'));
      cleanup = startAttemptCleanup({ repo, config,
        onDeleted: count => app.log.info({ event: 'login_attempts_cleanup', deleted: count }, 'Attempt cleanup completed'),
        onError: failure => app.log.error({ event: 'login_attempts_cleanup_failed', ...failure }, 'Attempt cleanup failed (details withheld)'),
      });
    });
    app.addHook('onClose', async () => { dueSoonJob?.stop(); await stopRealtime?.(); await cleanup?.stop(); await resetCleanup?.stop(); await pool.end(); });
    // Fastify onClose hooks run in reverse registration order: drain email & storage cleanup before Pool.end().
    attachAttachmentCleanup(app, attachmentService);
    attachAvatarCleanup(app, { repo, avatarStorage });
    attachEmailRuntime(app, pool, emailConfig, emailNotificationRepo.canDeliverNotification);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
    await app.listen({ port: config.port, host: '0.0.0.0' });
  } catch (err) {
    await pool.end();
    throw err;
  }
}

start().catch(err => {
  console.error(err);
  process.exit(1);
});
