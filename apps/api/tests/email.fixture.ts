import { randomBytes } from 'node:crypto';
import { readEmailConfig } from '../src/email/config.js';
import type { EmailCommand, EmailJob, EmailQueue, NewEmailJob, JobResult } from '../src/email/contracts.js';

export const emailConfig = (overrides: NodeJS.ProcessEnv = {}) => readEmailConfig({
  NODE_ENV: 'test', SMTP_HOST: 'localhost', SMTP_PORT: '1025', MAIL_FROM: 'flowboard@example.invalid',
  EMAIL_APP_URL: 'http://localhost:5173', EMAIL_PAYLOAD_KEY: randomBytes(32).toString('base64'), ...overrides,
});
export const command = (overrides: Partial<EmailCommand> = {}): EmailCommand => ({
  type: 'reset_password', recipient: 'user@example.invalid', token: 'synthetic-token',
  expiresAt: new Date(Date.now() + 3600_000), idempotencyKey: 'synthetic-event-1', ...overrides,
} as EmailCommand);

// Behavioral fake; intentionally does not claim to model PostgreSQL locking.
export class EmailQueueFake implements EmailQueue {
  jobs: EmailJob[] = [];
  private nextAttempts = new Map<string, Date>();
  async enqueue(input: NewEmailJob) {
    const previous = this.jobs.find(job => job.idempotencyKey === input.idempotencyKey);
    if (previous) return previous.id;
    this.jobs.push({ ...input, status: 'pending', attempts: 0, lockedBy: null });
    return input.id;
  }
  async claim(owner: string, _leaseMs: number) {
    const job = this.jobs.find(item => item.status === 'pending'
      && (this.nextAttempts.get(item.id)?.getTime() ?? 0) <= Date.now());
    if (!job) return null;
    job.status = 'processing'; job.attempts++; job.lockedBy = owner;
    return { ...job };
  }
  results: JobResult[] = [];
  async finish(job: EmailJob, result: JobResult) {
    this.results.push(result);
    const current = this.jobs.find(item => item.id === job.id)!;
    current.status = result.status;
    if (result.nextAttemptAt) this.nextAttempts.set(job.id, result.nextAttemptAt);
    return true;
  }
  async maintain() { return { expired: 0, recovered: 0, deleted: 0 }; }
}
