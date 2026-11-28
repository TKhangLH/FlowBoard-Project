import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import type { FirebasePushSender, PushPayload } from './contracts.js';

const FCM_BATCH_SIZE = 500;

export function createFirebaseAdminPushSender(projectId: string): FirebasePushSender {
  const app = initializeApp({
    credential: applicationDefault(),
    projectId,
  }, 'flowboard-push');
  const messaging = getMessaging(app);

  return {
    async send(fids: string[], payload: PushPayload) {
      const failures: Array<{ fid: string; code: string }> = [];
      for (let offset = 0; offset < fids.length; offset += FCM_BATCH_SIZE) {
        const batch = fids.slice(offset, offset + FCM_BATCH_SIZE);
        const result = await messaging.sendEach(batch.map(fid => ({
          fid,
          data: {
            title: payload.title,
            body: payload.body,
            url: payload.url,
          },
        })));

        result.responses.forEach((response, index) => {
          if (!response.success) {
            failures.push({
              fid: batch[index]!,
              code: response.error?.code ?? 'UNKNOWN_ERROR',
            });
          }
        });
      }
      return failures;
    },
  };
}
