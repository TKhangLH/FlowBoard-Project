import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSmtpSender } from '../src/email/provider.js';
import { emailConfig } from './email.fixture.js';

const smtp = vi.hoisted(() => ({ createTransport: vi.fn(), sendMail: vi.fn(), close: vi.fn() }));
vi.mock('nodemailer', () => ({ default: { createTransport: smtp.createTransport } }));
const mail = { recipient: 'synthetic@example.invalid', subject: 'Synthetic QA', html: '<p>Kiểm thử</p>',
  text: 'Kiểm thử', messageId: '<synthetic-qa@example.invalid>' };
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

describe('independent QA — remaining SMTP adapter boundaries (mock only)', () => {
  it('uses Mailpit SMTP without authentication or required STARTTLS', async () => {
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    smtp.sendMail.mockResolvedValue({ accepted: [mail.recipient], rejected: [] });
    await createSmtpSender(emailConfig({ SMTP_HOST: '127.0.0.1' })).send(mail);
    expect(smtp.createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: '127.0.0.1',
      port: 1025, secure: false, requireTLS: false, auth: undefined }));
  });

  it('maps production port 465, authentication and sender to SMTP options/message', async () => {
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    smtp.sendMail.mockResolvedValue({ accepted: [mail.recipient], rejected: [] });
    const config = emailConfig({ NODE_ENV: 'production', SMTP_HOST: 'smtp.example.invalid', SMTP_PORT: '465',
      SMTP_USER: 'synthetic-user', SMTP_PASS: 'synthetic-password', MAIL_FROM: 'from@example.invalid',
      EMAIL_APP_URL: 'https://app.example.invalid' });
    await createSmtpSender(config).send(mail);
    expect(smtp.createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: 'smtp.example.invalid',
      port: 465, secure: true, requireTLS: true, auth: { user: config.smtp.user, pass: config.smtp.pass } }));
    expect(smtp.sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: 'from@example.invalid', to: mail.recipient }));
  });

  it('cleans up transport and absolute-deadline timer when SMTP rejects before the deadline', async () => {
    vi.useFakeTimers();
    smtp.createTransport.mockReturnValue({ sendMail: smtp.sendMail, close: smtp.close });
    const error = Object.assign(new Error('synthetic SMTP rejection'), { responseCode: 550 });
    smtp.sendMail.mockRejectedValue(error);
    await expect(createSmtpSender(emailConfig()).send(mail)).rejects.toBe(error);
    expect(smtp.close).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });

  it('force-closes each active transport on external shutdown and rejects later sends', async () => {
    vi.useFakeTimers();
    const rejectSending: Array<(error: Error) => void> = [];
    const closes: Array<ReturnType<typeof vi.fn>> = [];
    smtp.createTransport.mockImplementation(() => {
      const index = closes.length;
      const close = vi.fn((options?: { force?: boolean }) => {
        if (options?.force) rejectSending[index](Object.assign(new Error('synthetic shutdown'), { code: 'ECONNECTION' }));
      });
      closes.push(close);
      return { close, sendMail: () => new Promise((_, reject) => { rejectSending[index] = reject; }) };
    });
    const sender = createSmtpSender(emailConfig());
    const first = sender.send(mail); const second = sender.send(mail);
    const settled = Promise.allSettled([first, second]);
    sender.close();
    expect((await settled).map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(closes).toHaveLength(2);
    for (const close of closes) expect(close).toHaveBeenCalledWith({ force: true });
    expect(vi.getTimerCount()).toBe(0);
    await expect(sender.send(mail)).rejects.toMatchObject({ code: 'ECONNECTION' });
    expect(smtp.createTransport).toHaveBeenCalledTimes(2);
  });
});
