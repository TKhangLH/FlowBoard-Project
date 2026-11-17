import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type { EmailConfig } from './config.js';
import type { EmailSender } from './contracts.js';

export function createSmtpSender(config: EmailConfig): EmailSender {
  let closed = false;
  const active = new Set<Transporter>();
  return {
    async send(message) {
      if (closed) throw Object.assign(new Error('SMTP sender stopped'), { code: 'ECONNECTION' });
      // A bounded one-message pool lets close() terminate the active socket on deadline.
      const transport = nodemailer.createTransport({
        pool: true, maxConnections: 1, maxMessages: 1,
        host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure,
        requireTLS: config.smtp.requireTLS,
        auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
        tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
        connectionTimeout: config.smtp.timeoutMs, greetingTimeout: config.smtp.timeoutMs,
        socketTimeout: config.smtp.timeoutMs, dnsTimeout: config.smtp.timeoutMs,
        logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true,
      });
      active.add(transport);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const sending = transport.sendMail({ from: config.from, to: message.recipient,
          subject: message.subject, html: message.html, text: message.text, messageId: message.messageId,
          disableFileAccess: true, disableUrlAccess: true });
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // Normal pool.close() drains busy connections; deadline must abort them.
            transport.close({ force: true });
            reject(Object.assign(new Error('SMTP deadline exceeded'), { code: 'ETIMEDOUT' }));
          }, config.smtp.timeoutMs);
        });
        const result = await Promise.race([sending, deadline]);
        if (result.accepted.length !== 1 || result.rejected.length > 0) {
          throw Object.assign(new Error('SMTP recipient rejected'), { code: 'EENVELOPE' });
        }
      } finally {
        clearTimeout(timer); transport.close(); active.delete(transport);
      }
    },
    close() { closed = true; for (const transport of active) transport.close({ force: true }); active.clear(); },
  };
}
