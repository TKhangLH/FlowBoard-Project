import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { EmailJob } from './contracts.js';

/** Bind routing metadata too: changing a stored recipient cannot redirect a secret. */
export const payloadContext = (job: Pick<EmailJob, 'id' | 'type' | 'recipient' | 'expiresAt'>) =>
  JSON.stringify([job.id, job.type, job.recipient, job.expiresAt.toISOString()]);

/** Versioned AES-256-GCM envelope with authenticated associated data. */
export class PayloadCipher {
  constructor(private readonly key: Buffer) {
    if (key.length !== 32) throw new Error('Invalid email encryption key');
  }
  encrypt(payload: unknown, jobId: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    cipher.setAAD(Buffer.from(jobId));
    const data = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
    return ['v1', nonce.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
  }
  decrypt(envelope: string, jobId: string): unknown {
    try {
      const [version, nonce, tag, data, extra] = envelope.split('.');
      if (version !== 'v1' || !nonce || !tag || !data || extra !== undefined) throw new Error();
      const iv = Buffer.from(nonce, 'base64'); const authTag = Buffer.from(tag, 'base64');
      if (iv.length !== 12 || authTag.length !== 16) throw new Error();
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAAD(Buffer.from(jobId)); decipher.setAuthTag(authTag);
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8'));
    } catch { throw new Error('Invalid encrypted email payload'); }
  }
}
