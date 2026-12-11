import { expect, it, vi } from 'vitest';
import { startDueSoonNotificationJob } from '../src/notifications/due-soon-job.js';

it('waits for the active due-soon scan on shutdown and prevents a second scan', async () => {
  let finishScan!: () => void;
  const scan = new Promise<void>(resolve => { finishScan = resolve; });
  const checkDueSoonCards = vi.fn(async () => {
    await scan;
    return { createdCount: 0, emailedCount: 0 };
  });
  const job = startDueSoonNotificationJob({ checkDueSoonCards });
  const running = job.runOnce();
  const overlapping = job.runOnce();
  const onStopped = vi.fn();
  const stopped = job.stop().then(onStopped);

  await Promise.resolve();
  expect(checkDueSoonCards).toHaveBeenCalledTimes(1);
  expect(onStopped).not.toHaveBeenCalled();

  finishScan();
  await Promise.all([running, overlapping, stopped]);
  expect(onStopped).toHaveBeenCalledTimes(1);
  await job.runOnce();
  expect(checkDueSoonCards).toHaveBeenCalledTimes(1);
});
