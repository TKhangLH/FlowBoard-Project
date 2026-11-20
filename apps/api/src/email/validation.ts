import { z } from 'zod';

const hasNoControls = (value: string) => ![...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
const common = {
  recipient: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  token: z.string().min(1).max(4096).refine(value => hasNoControls(value) && !/\s/.test(value)),
  expiresAt: z.date(), idempotencyKey: z.string().min(1).max(255).regex(/^[a-zA-Z0-9_:.-]+$/),
};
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
]);
