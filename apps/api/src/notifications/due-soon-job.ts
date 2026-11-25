import type { InAppNotificationService } from './contracts.js';

export const DEFAULT_DUE_SOON_INTERVAL_MS = 15 * 60 * 1000;

export function startDueSoonNotificationJob(
  service: Pick<InAppNotificationService, 'checkDueSoonCards'>,
  onError: (event: string) => void = () => {},
  intervalMs = DEFAULT_DUE_SOON_INTERVAL_MS,
) {
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await service.checkDueSoonCards();
    } catch {
      onError('due_soon_notification_job_failed');
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, intervalMs);
  timer.unref();

  return {
    runOnce: tick,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
