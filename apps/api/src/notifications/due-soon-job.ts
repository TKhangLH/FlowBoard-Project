import type { InAppNotificationService } from './contracts.js';

export const DEFAULT_DUE_SOON_INTERVAL_MS = 15 * 60 * 1000;

export function startDueSoonNotificationJob(
  service: Pick<InAppNotificationService, 'checkDueSoonCards'>,
  onError: (event: string) => void = () => {},
  intervalMs = DEFAULT_DUE_SOON_INTERVAL_MS,
) {
  let running: Promise<void> | undefined;
  let stopped = false;

  const tick = () => {
    if (stopped || running) return running ?? Promise.resolve();
    running = Promise.resolve()
      .then(() => service.checkDueSoonCards())
      .then(() => {})
      .catch(() => { onError('due_soon_notification_job_failed'); })
      .finally(() => { running = undefined; });
    return running;
  };

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref();

  return {
    runOnce: tick,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
