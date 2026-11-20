import { randomUUID } from 'node:crypto';
import type { EmailConfig } from './config.js';
import type { EmailDeliveryGuard, EmailJob, EmailLogger, EmailQueue, EmailSender, JobResult } from './contracts.js';
import { PayloadCipher, payloadContext } from './crypto.js';
import { emailCommandSchema } from './validation.js';
import { renderEmail } from './templates.js';
import { classifySmtpError, retryDelay } from './retry.js';

export class EmailWorker {
  private running?: Promise<void>;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private started = false;
  private readonly cipher: PayloadCipher;
  constructor(private readonly queue: EmailQueue, private readonly sender: EmailSender,
    private readonly config: EmailConfig, private readonly log: EmailLogger = () => {},
    private readonly now = () => new Date(), private readonly random = Math.random,
    private readonly beforeSend?: EmailDeliveryGuard) {
    this.cipher = new PayloadCipher(config.payloadKey);
  }
  start() {
    if (this.started || this.stopped) return;
    this.started = true;
    const tick = async () => {
      await this.runOnce();
      if (!this.stopped) { this.timer = setTimeout(() => { void tick(); }, this.config.pollMs); this.timer.unref(); }
    };
    void tick();
  }
  runOnce(): Promise<void> {
    if (this.stopped || this.running) return Promise.resolve();
    this.running = this.process().catch(() => {
      this.log({ event: 'email_worker_failed', code: 'QUEUE_UNAVAILABLE' });
    }).finally(() => { this.running = undefined; });
    return this.running;
  }
  async stop() {
    if (this.stopped) { await this.running; return; }
    this.stopped = true; clearTimeout(this.timer);
    await this.running; this.sender.close();
  }
  private async process() {
    const maintenance = await this.queue.maintain();
    this.log({ event: 'email_queue_maintenance', ...maintenance });
    for (let n = 0; n < this.config.batchSize && !this.stopped; n++) {
      // Claim only one job at a time: no preclaimed batch can expire waiting for SMTP.
      const job = await this.queue.claim(randomUUID(), this.config.leaseMs);
      if (!job) break;
      await this.deliver(job);
    }
  }
  private async deliver(job: EmailJob) {
    const started = this.now().getTime();
    let result: JobResult;
    if (job.expiresAt.getTime() <= started) {
      result = { status: 'failed', code: 'EXPIRED' };
    } else {
      let command;
      try {
        if (!job.payloadCiphertext) throw new Error();
        const payload = this.cipher.decrypt(job.payloadCiphertext, payloadContext(job));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
        command = emailCommandSchema.parse({ ...payload, type: job.type, recipient: job.recipient,
          expiresAt: job.expiresAt, idempotencyKey: job.idempotencyKey });
      } catch {
        await this.record(job, { status: 'failed', code: 'INVALID_PAYLOAD' }, started);
        return;
      }
      if (this.beforeSend) {
        try {
          const decision = await this.beforeSend(command);
          if (!decision.allow) {
            await this.record(job, { status: 'failed', code: decision.code ?? 'SUPPRESSED' }, started);
            return;
          }
        } catch {
          this.log({ event: 'email_delivery_guard_failed', jobId: job.id, type: job.type, code: 'GUARD_ERROR' });
          await this.record(job, { status: 'failed', code: 'GUARD_ERROR' }, started);
          return;
        }
      }
      // Check again immediately before invoking SMTP, after decrypt/validation/render.
      const rendered = renderEmail(command, this.config.appUrl);
      if (job.expiresAt.getTime() <= this.now().getTime()) result = { status: 'failed', code: 'EXPIRED' };
      else {
        try {
          await this.sender.send({ ...rendered, recipient: job.recipient,
            messageId: `<${job.id}@${new URL(this.config.appUrl).hostname}>` });
          result = { status: 'sent', code: null };
        } catch (error) {
          const failure = classifySmtpError(error);
          const nextAttemptAt = new Date(this.now().getTime()
            + retryDelay(job.attempts, this.config.baseDelayMs, this.config.maxDelayMs, this.random));
          const retry = failure.retryable && job.attempts < job.maxAttempts && nextAttemptAt < job.expiresAt;
          result = { status: retry ? 'pending' : 'failed', code: failure.code,
            ...(retry ? { nextAttemptAt } : {}) };
        }
      }
    }
    await this.record(job, result, started);
  }
  private async record(job: EmailJob, result: JobResult, started: number) {
    // If DB acknowledgement fails after SMTP acceptance, retain the lease for recovery.
    // This is at-least-once delivery: SMTP may have accepted the message already.
    const updated = await this.queue.finish(job, result);
    this.log({ event: updated ? 'email_job_finished' : 'email_lease_lost', jobId: job.id,
      type: job.type, attempt: job.attempts, status: updated ? result.status : 'unknown',
      ...(result.code ? { code: result.code } : {}), durationMs: Math.max(0, this.now().getTime() - started) });
  }
}
