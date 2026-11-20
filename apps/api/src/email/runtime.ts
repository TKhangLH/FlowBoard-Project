import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { EmailConfig } from './config.js';
import type { EmailDeliveryGuard, EmailService } from './contracts.js';
import { createEmailQueue } from './queue.js';
import { createEmailService } from './service.js';
import { createSmtpSender } from './provider.js';
import { EmailWorker } from './worker.js';

declare module 'fastify' { interface FastifyInstance { emailService: EmailService } }

/** Only the production entrypoint opts in. buildApp()/inject() creates no worker. */
export function attachEmailRuntime(
  app: FastifyInstance,
  pool: pg.Pool,
  config: EmailConfig,
  beforeSend?: EmailDeliveryGuard,
) {
  if (app.hasDecorator('emailService')) throw new Error('Email runtime already attached');
  const log = (event: Parameters<typeof app.log.info>[0]) => app.log.info(event, 'Email service event');
  const queue = createEmailQueue(pool, config);
  const worker = new EmailWorker(queue, createSmtpSender(config), config, log, undefined, undefined, beforeSend);
  app.decorate('emailService', createEmailService(queue, config, log));
  app.addHook('onListen', async () => { worker.start(); });
  app.addHook('onClose', async () => { await worker.stop(); });
  return worker;
}
