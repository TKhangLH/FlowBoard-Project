import type { FastifyInstance } from 'fastify';
import type { Repository } from '../repository.js';
import type { AvatarStorage } from './avatar-storage.js';

export interface AvatarCleanupRuntimeOptions {
  repo: Pick<Repository, 'cleanupAvatars'>;
  avatarStorage: AvatarStorage;
  now?: () => Date;
  intervalMs?: number;
}

/** One bounded sweep on listen (recovers pending jobs after restart), then every minute; drains before Pool closes. */
export function attachAvatarCleanup(
  app: FastifyInstance,
  { repo, avatarStorage, now = () => new Date(), intervalMs = 60000 }: AvatarCleanupRuntimeOptions,
) {
  if (!repo.cleanupAvatars) return;

  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<void> | undefined;
  let stopped = false;

  const sweep = () => {
    if (stopped || pending) return;
    pending = repo.cleanupAvatars!(url => avatarStorage.deleteByUrl(url), now(), 25)
      .then(result => {
        if (result.failed > 0) {
          app.log.error(
            { event: 'avatar_cleanup_deferred', failed: result.failed, deleted: result.deleted },
            'Avatar cleanup deferred; retry scheduled',
          );
        }
      })
      .catch(() => {
        app.log.error({ event: 'avatar_cleanup_failed' }, 'Avatar cleanup failed');
      })
      .finally(() => {
        pending = undefined;
      });
  };

  app.addHook('onListen', async () => {
    sweep();
    timer = setInterval(sweep, intervalMs);
    timer.unref();
  });

  app.addHook('onClose', async () => {
    stopped = true;
    if (timer) clearInterval(timer);
    await pending;
  });
}
