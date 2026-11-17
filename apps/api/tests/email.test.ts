import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { readEmailConfig } from '../src/email/config.js';
import { PayloadCipher } from '../src/email/crypto.js';
import { renderEmail } from '../src/email/templates.js';
import { createEmailService } from '../src/email/service.js';
import { classifySmtpError, retryDelay } from '../src/email/retry.js';
import { EmailWorker } from '../src/email/worker.js';
import { command, emailConfig, EmailQueueFake } from './email.fixture.js';

describe('email configuration', () => {
  it('fails closed without leaking invalid configuration values', () => {
    expect(() => readEmailConfig({ SMTP_PASS: 'synthetic-private-value' })).toThrow('Invalid email configuration (values withheld)');
  });
  it('supports local Mailpit and validates key, retry bounds and lease', () => {
    expect(emailConfig().smtp.port).toBe(1025);
    for (const values of [{ EMAIL_PAYLOAD_KEY: 'bad' }, { MAIL_QUEUE_MAX_ATTEMPTS: '0' },
      { MAIL_QUEUE_BASE_DELAY_MS: '9999999', MAIL_QUEUE_MAX_DELAY_MS: '100' },
      { MAIL_QUEUE_LEASE_MS: '1' }]) expect(() => emailConfig(values)).toThrow();
  });
  it('requires credentials, HTTPS and TLS outside local/test', () => {
    expect(() => emailConfig({ NODE_ENV: 'production' })).toThrow();
    expect(() => emailConfig({ EMAIL_ENV: 'staging' })).toThrow();
    expect(emailConfig({ EMAIL_ENV: 'production', EMAIL_APP_URL: 'https://app.example.invalid',
      SMTP_USER: 'synthetic', SMTP_PASS: 'synthetic', SMTP_PORT: '587' }).smtp.requireTLS).toBe(true);
    expect(() => emailConfig({ EMAIL_APP_URL: 'https://user:pass@example.invalid' })).toThrow();
  });
});

describe('Vietnamese templates and encrypted payload', () => {
  it('renders both templates with escaped dynamic HTML, text, CTA and footer', () => {
    const config = emailConfig();
    const reset = renderEmail(command(), config.appUrl);
    expect(reset.subject).toBe('Đặt lại mật khẩu FlowBoard');
    expect(reset.html).toContain('lang="vi"');
    expect(reset.text).toContain('Đặt lại mật khẩu');
    const invite = renderEmail(command({ type: 'invitation', boardName: '<script>&"\'' }), config.appUrl);
    expect(invite.html).toContain('&lt;script&gt;&amp;&quot;&#39;');
    expect(invite.html).not.toContain('<script>');
    expect(invite.html).toContain('FlowBoard');
    expect(invite.text).toContain('Lời mời');
    expect(new URL(invite.actionUrl).origin).toBe('http://localhost:5173');
    expect(new URL(invite.actionUrl).pathname).toBe('/invitations/accept');
  });
  it('encrypts with random nonce and rejects tampering, wrong key and swapped job identity', () => {
    const cipher = new PayloadCipher(randomBytes(32));
    const payload = { token: 'synthetic-private-token' };
    const encrypted = cipher.encrypt(payload, 'job-a');
    expect(encrypted).not.toContain(payload.token);
    expect(cipher.encrypt(payload, 'job-a')).not.toBe(encrypted);
    expect(cipher.decrypt(encrypted, 'job-a')).toEqual(payload);
    expect(() => cipher.decrypt(encrypted, 'job-b')).toThrow();
    expect(() => new PayloadCipher(randomBytes(32)).decrypt(encrypted, 'job-a')).toThrow();
    const pieces = encrypted.split('.'); pieces[2] = Buffer.alloc(16).toString('base64');
    expect(() => cipher.decrypt(pieces.join('.'), 'job-a')).toThrow();
  });
});

describe('enqueue boundary', () => {
  it('validates before queue writes; never logs rejected payloads', async () => {
    const queue = new EmailQueueFake(); const log = vi.fn();
    const service = createEmailService(queue, emailConfig(), log);
    for (const input of [command({ recipient: 'invalid-email' }), command({ expiresAt: new Date(0) }),
      command({ expiresAt: new Date(Date.now() + 604800_000) }),
      command({ token: '' }), { ...command(), actionUrl: 'https://evil.invalid' }]) {
      await expect(service.enqueue(input)).rejects.toThrow('Invalid email command');
    }
    expect(queue.jobs).toHaveLength(0);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic-token');
  });
  it('returns accepted only after DB confirmation, deduplicates and stores ciphertext', async () => {
    const queue = new EmailQueueFake(); const service = createEmailService(queue, emailConfig());
    const first = await service.enqueue(command());
    expect(first.status).toBe('accepted');
    expect(await service.enqueue(command())).toEqual(first);
    expect(queue.jobs).toHaveLength(1);
    expect(JSON.stringify(queue.jobs)).not.toContain('synthetic-token');
    const fail = vi.spyOn(queue, 'enqueue').mockRejectedValue(new Error('synthetic DB failure'));
    await expect(service.enqueue(command())).rejects.toThrow('Email enqueue failed');
    fail.mockRestore();
    let acknowledge!: (id: string) => void;
    vi.spyOn(queue, 'enqueue').mockImplementation(() => new Promise(resolve => { acknowledge = resolve; }));
    let resolved = false;
    const waiting = service.enqueue(command()).then(value => { resolved = true; return value; });
    await Promise.resolve(); expect(resolved).toBe(false);
    acknowledge('db-job'); expect(await waiting).toEqual({ jobId: 'db-job', status: 'accepted' });
  });
});

describe('worker retry and lifecycle', () => {
  it('bounds exponential delay including jitter and classifies safe errors', () => {
    expect(retryDelay(1, 1000, 10000, () => 0)).toBe(1000);
    expect(retryDelay(2, 1000, 10000, () => 0)).toBe(2000);
    expect(retryDelay(100, 1000, 10000, () => 1)).toBe(10000);
    expect(classifySmtpError({ responseCode: 451, message: 'secret' })).toEqual({ code: 'SMTP_TEMPORARY', retryable: true });
    expect(classifySmtpError({ responseCode: 550 })).toEqual({ code: 'SMTP_PERMANENT', retryable: false });
    expect(classifySmtpError({ code: 'EAUTH' }).retryable).toBe(false);
    expect(classifySmtpError({ code: 'EAUTH', responseCode: 454 }).retryable).toBe(true);
    expect(classifySmtpError({ code: 'ETIMEDOUT' }).retryable).toBe(true);
    expect(classifySmtpError(new Error('secret')).code).toBe('SMTP_UNKNOWN');
  });
  it('retries transient failures, fails at limit and never logs raw SMTP errors', async () => {
    vi.useFakeTimers();
    try {
    const config = emailConfig({ MAIL_QUEUE_MAX_ATTEMPTS: '2' });
    const queue = new EmailQueueFake(); await createEmailService(queue, config).enqueue(command());
    const log = vi.fn(); const send = vi.fn().mockRejectedValue({ responseCode: 451, response: 'synthetic-secret' });
    const worker = new EmailWorker(queue, { send, close: vi.fn() }, config, log);
    await worker.runOnce();
    expect(queue.results[0].status).toBe('pending');
    expect(queue.results[0].nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    await vi.advanceTimersByTimeAsync(queue.results[0].nextAttemptAt!.getTime() - Date.now());
    await worker.runOnce(); expect(queue.results[1].status).toBe('failed');
    expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic-secret');
    expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic-token');
    } finally { vi.useRealTimers(); }
  });
  it('fails permanent errors immediately and expires jobs before SMTP', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const send = vi.fn().mockRejectedValue({ responseCode: 550 });
    const worker = new EmailWorker(queue, { send, close: vi.fn() }, config);
    await worker.runOnce(); expect(queue.results[0].status).toBe('failed');
    await createEmailService(queue, config).enqueue(command({ idempotencyKey: 'second-event' }));
    queue.jobs[1].expiresAt = new Date(0);
    await worker.runOnce(); expect(send).toHaveBeenCalledTimes(1);
    expect(queue.results[1].code).toBe('EXPIRED');
  });
  it('does not overlap ticks and drains in-flight SMTP before closing', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    let complete!: () => void;
    const close = vi.fn(); const send = vi.fn(() => new Promise<void>(resolve => { complete = resolve; }));
    const worker = new EmailWorker(queue, { send, close }, config);
    const running = worker.runOnce();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await worker.runOnce(); expect(send).toHaveBeenCalledTimes(1);
    const stopping = worker.stop(); expect(close).not.toHaveBeenCalled();
    complete(); await running; await stopping;
    expect(queue.results[0].status).toBe('sent'); expect(close).toHaveBeenCalledOnce();
    await worker.runOnce(); expect(send).toHaveBeenCalledTimes(1);
  });
  it('rejects tampered routing metadata without sending the encrypted secret to a different recipient', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    queue.jobs[0].recipient = 'different@example.invalid';
    const send = vi.fn();
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(send).not.toHaveBeenCalled();
    expect(queue.results[0]).toEqual({ status: 'failed', code: 'INVALID_PAYLOAD' });
  });
  it('keeps an unacknowledged SMTP success recoverable and never logs sent after DB failure', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    vi.spyOn(queue, 'finish').mockRejectedValue(new Error('synthetic DB failure'));
    const send = vi.fn().mockResolvedValue(undefined); const log = vi.fn();
    const worker = new EmailWorker(queue, { send, close: vi.fn() }, config, log);
    await worker.runOnce(); expect(send).toHaveBeenCalledOnce();
    expect(queue.jobs[0].status).toBe('processing');
    expect(log).toHaveBeenCalledWith({ event: 'email_worker_failed', code: 'QUEUE_UNAVAILABLE' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('"status":"sent"');
    await worker.runOnce(); expect(send).toHaveBeenCalledOnce();
  });
});
