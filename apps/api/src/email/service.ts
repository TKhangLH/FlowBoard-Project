import { randomUUID } from 'node:crypto';
import type { EmailConfig } from './config.js';
import type { EmailLogger, EmailQueue, EmailService } from './contracts.js';
import { PayloadCipher, payloadContext } from './crypto.js';
import { emailCommandSchema } from './validation.js';

export function createEmailService(queue: EmailQueue, config: EmailConfig,
  log: EmailLogger = () => {}, now: () => Date = () => new Date()): EmailService {
  const cipher = new PayloadCipher(config.payloadKey);
  return {
    async enqueue(input) {
      const parsed = emailCommandSchema.safeParse(input);
      const current = now().getTime();
      if (!parsed.success || parsed.data.expiresAt.getTime() <= current
        || parsed.data.expiresAt.getTime() > current + config.ttlMs) {
        log({ event: 'email_rejected', code: 'INVALID_COMMAND' });
        throw new Error('Invalid email command');
      }
      const command = parsed.data; const id = randomUUID();
      const payload = command.type === 'reset_password' || command.type === 'verify_email'
        ? { token: command.token }
        : command.type === 'invitation'
          ? {
            token: command.token,
            boardName: command.boardName,
            ...(command.scopeType ? { scopeType: command.scopeType } : {}),
            ...(command.role ? { role: command.role } : {}),
          }
          : command.type === 'card_assigned'
            ? {
              token: command.token,
              cardId: command.cardId,
              boardId: command.boardId,
              recipientUserId: command.recipientUserId,
              cardTitle: command.cardTitle,
              boardName: command.boardName,
              actorName: command.actorName,
            }
            : command.type === 'card_due_soon'
              ? {
                token: command.token,
                cardId: command.cardId,
                boardId: command.boardId,
                recipientUserId: command.recipientUserId,
                cardTitle: command.cardTitle,
                boardName: command.boardName,
                actorName: command.actorName,
                dueDate: command.dueDate,
              }
              : {
                token: command.token,
                cardId: command.cardId,
                boardId: command.boardId,
                recipientUserId: command.recipientUserId,
                cardTitle: command.cardTitle,
                boardName: command.boardName,
                actorName: command.actorName,
                commentContent: command.commentContent,
              };
      const payloadCiphertext = cipher.encrypt(payload, payloadContext({ id, ...command }));
      try {
        const jobId = await queue.enqueue({ id, type: command.type, recipient: command.recipient,
          expiresAt: command.expiresAt, idempotencyKey: command.idempotencyKey, payloadCiphertext,
          maxAttempts: config.maxAttempts });
        log({ event: 'email_accepted', jobId, type: command.type });
        return { jobId, status: 'accepted' };
      } catch (error) {
        log({ event: 'email_enqueue_failed', code: 'QUEUE_UNAVAILABLE' });
        throw new Error('Email enqueue failed', { cause: error });
      }
    },
  };
}
