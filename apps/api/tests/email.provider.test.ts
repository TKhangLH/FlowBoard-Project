import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSmtpSender } from '../src/email/provider.js';
import { emailConfig } from './email.fixture.js';

const smtp = vi.hoisted(() => ({ createTransport: vi.fn(), sendMail: vi.fn(), close: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: smtp.createTransport } }));
const message = { recipient: 'user@example.invalid', subject: 'Tiếng Việt', html: '<p>Kiểm thử</p>',
  text: 'Kiểm thử', messageId: '<synthetic@example.invalid>' };
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

describe('SMTP adapter (mock only; does not prove Mailpit delivery)', () => {
  it('uses verified TLS, disables content access and keeps SMTP debug off', async () => {
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    smtp.sendMail.mockResolvedValue({ accepted: [message.recipient], rejected: [] });
    const sender = createSmtpSender(emailConfig({ EMAIL_ENV: 'staging', EMAIL_APP_URL: 'https://app.example.invalid',
      SMTP_PORT: '587', SMTP_USER: 'synthetic-user', SMTP_PASS: 'synthetic-pass' }));
    await sender.send(message);
    expect(smtp.createTransport).toHaveBeenCalledWith(expect.objectContaining({ secure: false, requireTLS: true,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' }, logger: false, debug: false,
      disableFileAccess: true, disableUrlAccess: true }));
    expect(smtp.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: message.recipient, text: message.text,
      html: message.html, messageId: message.messageId }));
    expect(smtp.close).toHaveBeenCalledOnce();
  });
  it('bounds total SMTP send time and closes transport at deadline', async () => {
    vi.useFakeTimers();
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    smtp.sendMail.mockImplementation(() => new Promise(() => {}));
    const config = emailConfig(); const sender = createSmtpSender(config);
    const pending = expect(sender.send(message)).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    await vi.advanceTimersByTimeAsync(config.smtp.timeoutMs); await pending;
    expect(smtp.close).toHaveBeenCalledWith({ force: true });
    sender.close(); await expect(sender.send(message)).rejects.toMatchObject({ code: 'ECONNECTION' });
  });
  it('rejects SMTP results with no accepted recipient', async () => {
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    smtp.sendMail.mockResolvedValue({ accepted: [], rejected: [message.recipient] });
    await expect(createSmtpSender(emailConfig()).send(message)).rejects.toMatchObject({ code: 'EENVELOPE' });
  });
});
