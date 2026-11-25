export type EmailNotificationBase = {
  cardId: string;
  boardId: string;
  recipientUserId: string;
  cardTitle: string;
  boardName: string;
  actorName: string;
};

export type EmailCommand = {
  recipient: string; token: string; expiresAt: Date; idempotencyKey: string;
} & (
  | { type: 'reset_password' }
  | { type: 'verify_email' }
  | {
    type: 'invitation';
    boardName: string;
    scopeType?: 'board' | 'workspace';
    role?: 'Member' | 'Observer' | 'MEMBER';
  }
  | ({ type: 'card_assigned' } & EmailNotificationBase)
  | ({ type: 'card_comment'; commentContent: string } & EmailNotificationBase)
  | ({ type: 'comment_mention'; commentContent: string } & EmailNotificationBase)
  | ({ type: 'card_due_soon'; dueDate: string } & EmailNotificationBase)
);

export type EmailDeliveryGuard = (
  command: EmailCommand,
) => Promise<{ allow: boolean; code?: string }>;

/** Accepted means persisted only. SMTP completion is exclusively a worker concern. */
export interface EmailService {
  enqueue(command: EmailCommand): Promise<{ jobId: string; status: 'accepted' }>;
}
export type NewEmailJob = {
  id: string; type: EmailCommand['type']; recipient: string; payloadCiphertext: string;
  expiresAt: Date; idempotencyKey: string; maxAttempts: number;
};
export type EmailJob = Omit<NewEmailJob, 'payloadCiphertext'> & {
  payloadCiphertext: string | null;
  status: 'pending' | 'processing' | 'sent' | 'failed'; attempts: number; lockedBy: string | null;
};
export type JobResult = {
  status: 'pending' | 'sent' | 'failed'; code: string | null; nextAttemptAt?: Date;
};
export interface EmailQueue {
  enqueue(job: NewEmailJob): Promise<string>;
  claim(owner: string, leaseMs: number): Promise<EmailJob | null>;
  finish(job: EmailJob, result: JobResult): Promise<boolean>;
  maintain(): Promise<{ expired: number; recovered: number; deleted: number }>;
}
export type EmailMessage = { recipient: string; subject: string; html: string; text: string; messageId: string };
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
  close(): void;
}
export type EmailEvent = {
  event: string; jobId?: string; type?: EmailCommand['type']; attempt?: number;
  status?: string; code?: string; durationMs?: number; expired?: number; recovered?: number; deleted?: number;
};
export type EmailLogger = (event: EmailEvent) => void;
