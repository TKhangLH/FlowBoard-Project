import { z } from 'zod';

const hasNoControls = (value: string) => ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const hasNoUnsafeControls = (value: string) => ![...value].some(char => {
  const code = char.charCodeAt(0);
  return (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;
});
const common = {
  recipient: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  token: z.string().min(1).max(4096).refine(value => hasNoControls(value) && !/\s/.test(value)),
  expiresAt: z.date(), idempotencyKey: z.string().min(1).max(255).regex(/^[a-zA-Z0-9_:.-]+$/),
};
const notificationFields = {
  cardId: z.string().uuid(),
  boardId: z.string().uuid(),
  recipientUserId: z.string().uuid(),
  cardTitle: z.string().trim().min(1).max(255).refine(hasNoControls),
  boardName: z.string().trim().min(1).max(255).refine(hasNoControls),
  actorName: z.string().trim().min(1).max(255).refine(hasNoControls),
};
const commentContentField = z.string().trim().min(1).max(5000).refine(hasNoUnsafeControls);

export const emailCommandSchema = z.discriminatedUnion('type', [
  z.object({ ...common, type: z.literal('reset_password') }).strict(),
  z.object({ ...common, type: z.literal('verify_email') }).strict(),
  z
    .object({
      ...common,
      type: z.literal('invitation'),
      boardName: z.string().trim().min(1).max(255).refine(hasNoControls),
      scopeType: z.enum(['board', 'workspace']).optional(),
      role: z.enum(['Member', 'Observer', 'MEMBER']).optional(),
    })
    .strict(),
  z.object({ ...common, ...notificationFields, type: z.literal('card_assigned') }).strict(),
  z.object({ ...common, ...notificationFields, commentContent: commentContentField, type: z.literal('card_comment') }).strict(),
  z.object({ ...common, ...notificationFields, commentContent: commentContentField, type: z.literal('comment_mention') }).strict(),
  z.object({ ...common, ...notificationFields, dueDate: z.string().trim().min(1).max(64).refine(hasNoControls), type: z.literal('card_due_soon') }).strict(),
]);
