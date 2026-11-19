import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';

export type ScopeType = 'board' | 'workspace';
export type Scope = { type: ScopeType; id: string };
export const idSchema = z.string().uuid().transform(value => value.toLowerCase());
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const linkInviteSchema = (scope: ScopeType) => z.object({
  role: scope === 'board' ? z.enum(['Member', 'Observer']) : z.literal('MEMBER'),
}).strict();
export const emailInviteSchema = (scope: ScopeType) => linkInviteSchema(scope).extend({
  emails: z.array(z.string().trim().toLowerCase().max(254).pipe(z.email())).min(1).max(50)
    .transform(emails => [...new Set(emails)]),
});
export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');
export const validInvitation = (invite: { status: string; expiresAt: Date }, now: Date) =>
  invite.status === 'pending' && invite.expiresAt.getTime() > now.getTime();

export class InvitationError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly code?: string,
    public readonly details?: { email: string }) { super(message); }
}
export const invalidInvitation = () => new InvitationError(410, 'Liên kết mời không hợp lệ hoặc đã hết hạn.', 'INVITATION_INVALID');
