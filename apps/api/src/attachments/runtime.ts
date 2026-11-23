import type { FastifyInstance } from 'fastify';
import type { AttachmentService } from './service.js';

/** One bounded sweep on listen, then every minute; drain before the shared Pool closes. */
export function attachAttachmentCleanup(app: FastifyInstance, service: Pick<AttachmentService, 'cleanup'>) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<void> | undefined;
  let stopped = false;
  const sweep = () => {
    if (stopped || pending) return;
    pending = service.cleanup().catch(() => { app.log.error({ event: 'attachment_cleanup_failed' }, 'Attachment cleanup failed'); })
      .finally(() => { pending = undefined; });
  };
  app.addHook('onListen', async () => { sweep(); timer = setInterval(sweep, 60000); timer.unref(); });
  app.addHook('onClose', async () => { stopped = true; if (timer) clearInterval(timer); await pending; });
}
