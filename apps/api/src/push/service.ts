import type { InAppNotificationDto } from '../notifications/contracts.js';
import type {
  FirebasePushSender,
  PushInstallationsRepository,
  PushNotificationService,
} from './contracts.js';

export interface CreatePushNotificationServiceOptions {
  repo: PushInstallationsRepository;
  sender?: FirebasePushSender;
  log?: (event: Record<string, unknown>) => void;
}

function notificationUrl(notification: InAppNotificationDto): string {
  if (!notification.boardId) return '/notifications';

  const query = new URLSearchParams();
  if (notification.cardId) query.set('cardId', notification.cardId);
  if (notification.commentId) query.set('commentId', notification.commentId);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : '';
  return `/boards/${notification.boardId}${suffix}`;
}

const INVALID_FID_CODES = new Set([
  'messaging/installation-id-not-found',
  'messaging/registration-token-not-registered',
]);

export function createPushNotificationService({
  repo,
  sender,
  log = () => {},
}: CreatePushNotificationServiceOptions): PushNotificationService {
  return {
    deliveryConfigured: Boolean(sender),

    registerInstallation(userId, fid) {
      return repo.save(userId, fid);
    },

    removeInstallation(userId, fid) {
      return repo.removeForUser(userId, fid);
    },

    async notify(notification) {
      if (!sender) return;

      try {
        const fids = await repo.listForUser(notification.userId);
        if (fids.length === 0) return;

        const failures = await sender.send(fids, {
          title: notification.title,
          body: notification.message.slice(0, 240),
          url: notificationUrl(notification),
        });
        for (const failure of failures) {
          if (INVALID_FID_CODES.has(failure.code)) {
            await repo.remove(failure.fid);
          }
        }
      } catch (error) {
        log({
          event: 'firebase_push_delivery_failed',
          notificationId: notification.id,
          error: error instanceof Error ? error.message : 'UNKNOWN_ERROR',
        });
      }
    },
  };
}
