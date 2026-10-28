import { safeFailure } from './diagnostics.js';
import type { Config } from './config.js';
import type { Repository } from './repository.js';

export function startAttemptCleanup(options: {
  repo: Repository; config: Config; now?: () => Date;
  onDeleted: (count: number) => void; onError: (failure: ReturnType<typeof safeFailure>) => void;
}) {
  let running: Promise<void> | undefined;
  let stopped = false;
  const run = () => {
    if (stopped || running) return running ?? Promise.resolve();
    const now = (options.now ?? (() => new Date()))();
    const cutoff = new Date(now.getTime() - options.config.attemptRetentionSeconds * 1000);
    running = Promise.resolve().then(() => options.repo.cleanupAttempts(cutoff, now, options.config.attemptCleanupBatchSize))
      .then(count => { options.onDeleted(count); })
      .catch(error => { options.onError(safeFailure(error, 'cleanup.delete_attempts')); })
      .finally(() => { running = undefined; });
    return running;
  };
  // No DB operation at creation; one bounded batch per tick, never overlapping in this process.
  const timer = setInterval(() => { void run(); }, options.config.attemptCleanupIntervalSeconds * 1000);
  timer.unref();
  return {
    run,
    async stop() { stopped = true; clearInterval(timer); await running; },
  };
}
