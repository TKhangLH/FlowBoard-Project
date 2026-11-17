import { createDecipheriv } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PayloadCipher, payloadContext } from '../src/email/crypto.js';
import { createEmailService } from '../src/email/service.js';
import { renderEmail } from '../src/email/templates.js';
import { classifySmtpError, retryDelay } from '../src/email/retry.js';
import { EmailWorker } from '../src/email/worker.js';
import { command, emailConfig, EmailQueueFake } from './email.fixture.js';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('independent QA — missing configuration boundaries', () => {
  it.each([
    ['path', { EMAIL_APP_URL: 'https://app.example.invalid/other' }],
    ['query', { EMAIL_APP_URL: 'https://app.example.invalid?redirect=evil' }],
    ['fragment', { EMAIL_APP_URL: 'https://app.example.invalid/#secret' }],
    ['non-HTTP scheme', { EMAIL_APP_URL: 'ftp://app.example.invalid' }],
    ['external HTTP', { EMAIL_APP_URL: 'http://app.example.invalid' }],
    ['production downgraded to local', { NODE_ENV: 'production', EMAIL_ENV: 'local' }],
    ['username without password', { SMTP_USER: 'synthetic-user' }],
    ['password without username', { SMTP_PASS: 'synthetic-password' }],
    ['465 without implicit TLS', { SMTP_PORT: '465', SMTP_SECURE: 'false' }],
  ] satisfies [string, NodeJS.ProcessEnv][] )('rejects %s without echoing configuration', (_label, env) => {
    expect(() => emailConfig(env)).toThrow(/^Invalid email configuration \(values withheld\)$/);
  });

  it('maps SMTP and queue overrides without losing environment settings', () => {
    const config = emailConfig({ NODE_ENV: 'production', EMAIL_ENV: 'staging',
      SMTP_HOST: 'smtp.example.invalid', SMTP_PORT: '465', SMTP_USER: 'synthetic-user',
      SMTP_PASS: 'synthetic-password', MAIL_FROM: 'sender@example.invalid',
      EMAIL_APP_URL: 'https://app.example.invalid', MAIL_QUEUE_MAX_ATTEMPTS: '5',
      MAIL_QUEUE_BASE_DELAY_MS: '250', MAIL_QUEUE_MAX_DELAY_MS: '4000' });
    expect(config).toMatchObject({ environment: 'staging', from: 'sender@example.invalid',
      appUrl: 'https://app.example.invalid', maxAttempts: 5, baseDelayMs: 250, maxDelayMs: 4000,
      smtp: { host: 'smtp.example.invalid', port: 465, secure: true, requireTLS: true,
        user: 'synthetic-user', pass: 'synthetic-password' } });
  });
});

describe('independent QA — invitation, URL and validation gaps', () => {
  it('accepts normalized invitation, encrypts board/token and delivers Vietnamese content to the intended recipient', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    const input = command({ type: 'invitation', boardName: 'Dự án FlowBoard', recipient: '  NEW_MEMBER@EXAMPLE.INVALID  ' });
    const accepted = await createEmailService(queue, config).enqueue(input);
    const job = queue.jobs[0];
    expect(accepted).toEqual({ jobId: job.id, status: 'accepted' });
    expect(job.recipient).toBe('new_member@example.invalid');
    expect(JSON.stringify(job)).not.toContain('Dự án FlowBoard');
    expect(JSON.stringify(job)).not.toContain(input.token);
    // Verify the algorithm independently using Node crypto rather than the production decrypt method.
    const [version, nonce, tag, encrypted] = job.payloadCiphertext!.split('.');
    expect(version).toBe('v1'); expect(Buffer.from(nonce, 'base64')).toHaveLength(12);
    expect(Buffer.from(tag, 'base64')).toHaveLength(16);
    const decipher = createDecipheriv('aes-256-gcm', config.payloadKey, Buffer.from(nonce, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    decipher.setAAD(Buffer.from(JSON.stringify([job.id, job.type, job.recipient, job.expiresAt.toISOString()])));
    const decoded = Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]);
    expect(JSON.parse(decoded.toString('utf8'))).toEqual({ token: input.token, boardName: 'Dự án FlowBoard' });
    const send = vi.fn().mockResolvedValue(undefined);
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(send).toHaveBeenCalledOnce();
    const mail = send.mock.calls[0][0];
    expect(mail.recipient).toBe(job.recipient);
    expect(mail.subject).toBe('Lời mời tham gia Board trên FlowBoard');
    expect(mail.html).toContain('Dự án FlowBoard'); expect(mail.text).toContain('Dự án FlowBoard');
    expect(mail.html).toContain('Chấp nhận lời mời');
    expect(queue.results).toEqual([{ status: 'sent', code: null }]);
  });

  it('encodes a token as one query value on the trusted reset origin and preserves HTML/text CTA', () => {
    const token = 'synthetic&next=https://evil.invalid/#"\'<tag>+%';
    const rendered = renderEmail(command({ token }), 'https://app.example.invalid');
    const url = new URL(rendered.actionUrl);
    expect(url.origin).toBe('https://app.example.invalid'); expect(url.pathname).toBe('/reset-password');
    expect([...url.searchParams.keys()]).toEqual(['token']);
    expect(url.searchParams.get('token')).toBe(token); expect(url.hash).toBe('');
    expect(rendered.html).toContain(`href="${rendered.actionUrl}"`);
    expect(rendered.html).not.toContain('<tag>');
    expect(rendered.text).toContain(rendered.actionUrl);
    expect(rendered.html).toContain('<meta charset="UTF-8">');
    expect(rendered.html).toContain('<footer>');
    expect(rendered.text).toContain('Nếu bạn không yêu cầu email này');
  });

  it.each([
    ['recipient header injection', { recipient: 'user@example.invalid\r\nBcc: other@example.invalid' }],
    ['token control character', { token: 'synthetic\u0000token' }],
    ['invitation without board', { type: 'invitation' }],
    ['board header injection', { type: 'invitation', boardName: 'Board\r\nInjected' }],
  ])('rejects %s before calling repository enqueue', async (_label, overrides) => {
    const queue = new EmailQueueFake(); const enqueue = vi.spyOn(queue, 'enqueue');
    await expect(createEmailService(queue, emailConfig()).enqueue({ ...command(), ...overrides } as never))
      .rejects.toThrow('Invalid email command');
    expect(enqueue).not.toHaveBeenCalled();
  });
});

describe('independent QA — retry and provider error normalization', () => {
  it('uses nonzero jitter before saturation and caps the jittered delay', () => {
    expect(retryDelay(3, 1000, 10000, () => 0.5)).toBe(4500);
    expect(retryDelay(3, 1000, 10000, () => 1)).toBe(5000);
    expect(retryDelay(4, 1000, 9000, () => 1)).toBe(9000);
  });

  // These shapes follow installed Nodemailer 10.5.0 SMTPConnection._formatError,
  // which replaces code with EDNS/ESOCKET and preserves the system code as originalCode.
  it('retries temporary DNS failures normalized by Nodemailer (regression)', () => {
    expect(classifySmtpError({ code: 'EDNS', originalCode: 'EAI_AGAIN' }).retryable).toBe(true);
  });

  it('does not retry permanent certificate failures normalized by Nodemailer (regression)', () => {
    expect(classifySmtpError({ code: 'ESOCKET', originalCode: 'CERT_HAS_EXPIRED' }).retryable).toBe(false);
  });

  it.each(['EAUTH', 'EENVELOPE', 'EMESSAGE'])('does not schedule another attempt for %s', async code => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const send = vi.fn().mockRejectedValue({ code });
    const worker = new EmailWorker(queue, { send, close: vi.fn() }, config);
    await worker.runOnce(); await worker.runOnce();
    expect(send).toHaveBeenCalledOnce();
    expect(queue.results[0].status).toBe('failed');
    expect(queue.results[0].nextAttemptAt).toBeUndefined();
  });

  it('does not schedule a retry exactly at the link expiry', async () => {
    vi.useFakeTimers();
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command({ expiresAt: new Date(Date.now() + config.baseDelayMs) }));
    const send = vi.fn().mockRejectedValue({ responseCode: 451 });
    await new EmailWorker(queue, { send, close: vi.fn() }, config, undefined, () => new Date(), () => 0).runOnce();
    expect(queue.results).toEqual([{ status: 'failed', code: 'SMTP_TEMPORARY' }]);
  });

  it('rechecks expiry immediately before SMTP even when the job was live at claim', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const expiresAt = queue.jobs[0].expiresAt.getTime();
    const now = vi.fn().mockReturnValueOnce(new Date(expiresAt - 1)).mockReturnValue(new Date(expiresAt));
    const send = vi.fn();
    await new EmailWorker(queue, { send, close: vi.fn() }, config, undefined, now).runOnce();
    expect(send).not.toHaveBeenCalled();
    expect(queue.results).toEqual([{ status: 'failed', code: 'EXPIRED' }]);
  });
});

describe('independent QA — encrypted payload and safe logging', () => {
  it.each(['id', 'type', 'expiresAt'] as const)('rejects altered authenticated metadata: %s', async field => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const job = queue.jobs[0];
    if (field === 'id') job.id = 'different-synthetic-job';
    if (field === 'type') job.type = 'invitation';
    if (field === 'expiresAt') job.expiresAt = new Date(job.expiresAt.getTime() + 1000);
    const send = vi.fn();
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(send).not.toHaveBeenCalled();
    expect(queue.results[0]).toEqual({ status: 'failed', code: 'INVALID_PAYLOAD' });
  });

  it('rejects schema-invalid payload even with a valid GCM authentication tag', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const job = queue.jobs[0];
    job.payloadCiphertext = new PayloadCipher(config.payloadKey).encrypt({ token: '', extra: 'untrusted' }, payloadContext(job));
    const send = vi.fn();
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(send).not.toHaveBeenCalled(); expect(queue.results[0].code).toBe('INVALID_PAYLOAD');
  });

  it('redacts nested secret-bearing DB and SMTP failures from events and service errors', async () => {
    const config = emailConfig({ SMTP_USER: 'synthetic-user', SMTP_PASS: 'synthetic-password-for-qa' });
    const input = command({ token: 'synthetic-private-token-for-qa' });
    const queue = new EmailQueueFake(); const log = vi.fn();
    const secretError = Object.assign(new Error(`<a href="https://app.example.invalid/?token=${input.token}">secret</a>`),
      { code: 'EAUTH', response: config.smtp.pass, cause: { password: config.smtp.pass, token: input.token } });
    const enqueue = vi.spyOn(queue, 'enqueue').mockRejectedValueOnce(secretError);
    const service = createEmailService(queue, config, log);
    await expect(service.enqueue(input)).rejects.toThrow(/^Email enqueue failed$/);
    enqueue.mockRestore(); await service.enqueue(input);
    await new EmailWorker(queue, { send: vi.fn().mockRejectedValue(secretError), close: vi.fn() }, config, log).runOnce();
    const events = JSON.stringify(log.mock.calls);
    for (const secret of [input.token, config.smtp.pass!, input.recipient, '<a href', 'secretError'])
      expect(events).not.toContain(secret);
    expect(events).toContain('SMTP_AUTH');
  });
});

describe('independent QA — worker timing, lease outcomes and at-least-once', () => {
  it('drains in-flight DB maintenance before releasing sender and does not claim during shutdown', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    let releaseMaintenance!: () => void;
    vi.spyOn(queue, 'maintain').mockImplementation(() => new Promise(resolve => {
      releaseMaintenance = () => resolve({ expired: 0, recovered: 0, deleted: 0 });
    }));
    const claim = vi.spyOn(queue, 'claim'); const close = vi.fn();
    const worker = new EmailWorker(queue, { send: vi.fn(), close }, config);
    const running = worker.runOnce(); const stopping = worker.stop();
    await Promise.resolve(); expect(close).not.toHaveBeenCalled();
    releaseMaintenance(); await running; await stopping;
    expect(claim).not.toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce();
  });

  it('keeps one polling timer, cancels it on idempotent stop and cannot restart after stop', async () => {
    vi.useFakeTimers();
    const config = emailConfig(); const queue = new EmailQueueFake();
    const maintain = vi.spyOn(queue, 'maintain'); const close = vi.fn();
    const worker = new EmailWorker(queue, { send: vi.fn(), close }, config);
    worker.start(); worker.start();
    await vi.advanceTimersByTimeAsync(0); expect(maintain).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(config.pollMs * 2); expect(maintain).toHaveBeenCalledTimes(3);
    await worker.stop(); await worker.stop(); worker.start();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(config.pollMs * 2);
    expect(maintain).toHaveBeenCalledTimes(3); expect(close).toHaveBeenCalledOnce();
  });

  it('contains maintenance failure, retries next poll and releases sender on stop', async () => {
    vi.useFakeTimers();
    const config = emailConfig(); const queue = new EmailQueueFake(); const log = vi.fn();
    const maintain = vi.spyOn(queue, 'maintain').mockRejectedValueOnce(new Error('synthetic-db-error'));
    const claim = vi.spyOn(queue, 'claim'); const close = vi.fn();
    const worker = new EmailWorker(queue, { send: vi.fn(), close }, config, log);
    worker.start(); await vi.advanceTimersByTimeAsync(0);
    expect(claim).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({ event: 'email_worker_failed', code: 'QUEUE_UNAVAILABLE' });
    await vi.advanceTimersByTimeAsync(config.pollMs);
    expect(maintain).toHaveBeenCalledTimes(2); expect(claim).toHaveBeenCalledOnce();
    await worker.stop(); expect(close).toHaveBeenCalledOnce();
  });

  it('does not report sent when completion loses its lease', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    vi.spyOn(queue, 'finish').mockResolvedValue(false);
    const log = vi.fn(); const send = vi.fn().mockResolvedValue(undefined);
    await new EmailWorker(queue, { send, close: vi.fn() }, config, log).runOnce();
    expect(send).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: 'email_lease_lost', status: 'unknown' }));
    expect(JSON.stringify(log.mock.calls)).not.toContain('"status":"sent"');
  });

  it('may resend with stable Message-ID after SMTP accepted but DB acknowledgement was lost', async () => {
    const config = emailConfig(); const queue = new EmailQueueFake();
    await createEmailService(queue, config).enqueue(command());
    const finish = vi.spyOn(queue, 'finish').mockRejectedValueOnce(new Error('synthetic lost acknowledgement'));
    const send = vi.fn().mockResolvedValue(undefined);
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(queue.jobs[0].status).toBe('processing');
    // Model the DB recovery outcome only. This fake does not prove SQL lease/concurrency behavior.
    queue.jobs[0].status = 'pending'; queue.jobs[0].lockedBy = null;
    await new EmailWorker(queue, { send, close: vi.fn() }, config).runOnce();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].messageId).toBe(send.mock.calls[1][0].messageId);
    expect(finish).toHaveBeenCalledTimes(2); expect(queue.jobs[0].status).toBe('sent');
  });
});
