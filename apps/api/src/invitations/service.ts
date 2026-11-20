import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { EmailConfig } from '../email/config.js';
import { createEmailQueue } from '../email/queue.js';
import { createEmailService } from '../email/service.js';
import { renderEmail } from '../email/templates.js';
import { createBoardAuthorization } from '../authorization/service.js';
import { createDbBoardReaders } from '../authorization/repository.js';
import { emailInviteSchema, linkInviteSchema, idSchema, tokenSchema, tokenHash, newToken,
  validInvitation, InvitationError, invalidInvitation, type Scope } from './schema.js';

type Invitation = {
  id: string; kind: 'email' | 'link'; boardId: string | null; workspaceId: string | null;
  email: string | null; role: string; status: string; expiresAt: Date; createdAt: Date;
};
const columns = `id,kind,board_id AS "boardId",workspace_id AS "workspaceId",invitee_email_normalized AS email,
  invited_role AS role,status,expires_at AS "expiresAt",created_at AS "createdAt"`;
const tables = (scope: Scope) => scope.type === 'board'
  ? { resource: 'boards', members: 'board_members', key: 'board_id' }
  : { resource: 'workspaces', members: 'workspace_members', key: 'workspace_id' };
const scopeOf = (invite: Invitation): Scope => invite.boardId
  ? { type: 'board', id: invite.boardId } : { type: 'workspace', id: invite.workspaceId! };
const missing = () => new InvitationError(404, 'Not Found');
const forbidden = () => new InvitationError(403, 'Forbidden');

/** All membership writes use the existing tables. Scope -> invitation is the
 * global lock order, shared with PBI-009's Board membership transactions. */
export function createInvitationService(pool: Pick<Pool, 'connect'>, config: EmailConfig, now = () => new Date()) {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT'); return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  async function lockScope(client: PoolClient, scope: Scope) {
    const parsed = idSchema.safeParse(scope.id);
    if (!parsed.success) throw new InvitationError(400, 'Invalid scope');
    scope.id = parsed.data;
    const row = (await client.query(`SELECT id,name FROM ${tables(scope).resource} WHERE id=$1 FOR UPDATE`, [scope.id])).rows[0];
    if (!row) throw missing();
    return row as { id: string; name: string };
  }
  async function authorize(client: PoolClient, scope: Scope, actor: string) {
    if (scope.type === 'board') {
      await createBoardAuthorization(createDbBoardReaders(client)).assertAllowed({ actor: { userId: actor },
        action: 'board.member.add', target: { kind: 'board', boardId: scope.id } });
    } else {
      const role = (await client.query('SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2 FOR UPDATE', [scope.id, actor])).rows[0]?.role;
      if (role !== 'OWNER' && role !== 'ADMIN') throw forbidden();
    }
  }
  async function findToken(client: PoolClient, token: string) {
    if (!tokenSchema.safeParse(token).success) throw invalidInvitation();
    const row = (await client.query<Invitation>(`SELECT ${columns} FROM invitations WHERE token_hash=$1`, [tokenHash(token)])).rows[0];
    if (!row) throw invalidInvitation();
    return row;
  }
  async function lockInvitation(client: PoolClient, scope: Scope, inviteId: string) {
    if (!idSchema.safeParse(inviteId).success) throw missing();
    const row = (await client.query<Invitation>(`SELECT ${columns} FROM invitations WHERE id=$1 AND ${tables(scope).key}=$2 FOR UPDATE`, [inviteId, scope.id])).rows[0];
    if (!row) throw missing();
    if (row.status === 'revoked') throw new InvitationError(410, 'Lời mời đã bị thu hồi. Hãy liên hệ người mời để nhận liên kết mới.', 'INVITATION_REVOKED');
    if (row.status === 'accepted') throw new InvitationError(410, 'Lời mời đã được sử dụng.', 'INVITATION_ALREADY_USED');
    if (row.expiresAt.getTime() <= now().getTime()) throw new InvitationError(410, 'Lời mời đã hết hạn. Hãy liên hệ người mời để gửi lại lời mời.', 'INVITATION_EXPIRED');
    if (!validInvitation(row, now())) throw invalidInvitation();
    return row;
  }
  return {
    async create(scope: Scope, actor: string, kind: 'email' | 'link', input: unknown) {
      return transaction(async client => {
        const resource = await lockScope(client, scope); await authorize(client, scope, actor);
        const parsed = (kind === 'email' ? emailInviteSchema(scope.type) : linkInviteSchema(scope.type)).safeParse(input);
        if (!parsed.success) throw new InvitationError(400, 'Dữ liệu lời mời không hợp lệ.');
        const role = parsed.data.role;
        const emails: (string | null)[] = 'emails' in parsed.data && Array.isArray(parsed.data.emails)
          ? parsed.data.emails : [null];
        const current = now();
        const expiresAt = new Date(+current + Math.min(config.ttlMs, 7 * 86400000));
        const result: (Invitation & { inviteUrl?: string })[] = [];
        for (const email of emails) {
          if (email) {
            const t = tables(scope);
            const member = await client.query(`SELECT 1 FROM ${t.members} m JOIN users u ON u.id=m.user_id
              WHERE m.${t.key}=$1 AND lower(btrim(u.email))=$2`, [scope.id, email]);
            if (member.rows.length) throw new InvitationError(409,
              `Email này đã là thành viên của ${scope.type === 'board' ? 'Board' : 'Workspace'}`, undefined, { email });
            await client.query(`UPDATE invitations SET status='revoked',revoked_at=$3,updated_at=$3
              WHERE ${t.key}=$1 AND invitee_email_normalized=$2 AND status='pending' AND expires_at <= $3`, [scope.id, email, current]);
            if ((await client.query(`SELECT id FROM invitations WHERE ${t.key}=$1 AND invitee_email_normalized=$2 AND status='pending'`, [scope.id, email])).rows.length) {
              throw new InvitationError(409, 'Email đang có lời mời chờ chấp nhận.', undefined, { email });
            }
          }
          const id = randomUUID(); const token = newToken();
          const row = (await client.query<Invitation>(`INSERT INTO invitations
            (id,kind,board_id,workspace_id,invitee_email_normalized,invited_role,token_hash,expires_at,created_by,created_at,updated_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING ${columns}`,
          [id, kind, scope.type === 'board' ? scope.id : null, scope.type === 'workspace' ? scope.id : null,
            email, role, tokenHash(token), expiresAt, actor, current])).rows[0];
          // Construct a queue bound to THIS PoolClient, never to the global Pool.
          if (email) await createEmailService(createEmailQueue(client, config), config, undefined, now).enqueue({
            type: 'invitation', recipient: email, token, boardName: resource.name, scopeType: scope.type,
            role: role as 'Member' | 'Observer' | 'MEMBER',
            expiresAt, idempotencyKey: `invitation:${id}`,
          });
          result.push({ ...row, ...(kind === 'link' ? { inviteUrl: renderEmail({ type: 'invitation',
            recipient: 'unused@example.invalid', token, boardName: resource.name, expiresAt, idempotencyKey: id }, config.appUrl).actionUrl } : {}) });
        }
        return kind === 'email' ? result : result[0];
      });
    },
    async list(scope: Scope, actor: string) {
      return transaction(async client => {
        await lockScope(client, scope); await authorize(client, scope, actor);
        return (await client.query<Invitation>(`SELECT ${columns} FROM invitations
          WHERE ${tables(scope).key}=$1 AND status='pending' AND expires_at>$2 ORDER BY created_at,id`, [scope.id, now()])).rows;
      });
    },
    async manage(scope: Scope, actor: string, id: string, operation: 'role' | 'revoke', input?: unknown) {
      return transaction(async client => {
        await lockScope(client, scope); await authorize(client, scope, actor);
        await lockInvitation(client, scope, id);
        if (operation === 'role') {
          const parsed = linkInviteSchema(scope.type).safeParse(input);
          if (!parsed.success) throw new InvitationError(400, 'Vai trò không hợp lệ.');
          return (await client.query<Invitation>(`UPDATE invitations SET invited_role=$2,updated_at=$3 WHERE id=$1 RETURNING ${columns}`, [id, parsed.data.role, now()])).rows[0];
        }
        return (await client.query<Invitation>(`UPDATE invitations SET status='revoked',revoked_at=$2,updated_at=$2 WHERE id=$1 RETURNING ${columns}`, [id, now()])).rows[0];
      });
    },
    async preview(token: string) {
      return transaction(async client => {
        const invite = await findToken(client, token);
        if (invite.status === 'revoked') throw new InvitationError(410, 'Lời mời đã bị thu hồi. Hãy liên hệ người mời để nhận liên kết mới.', 'INVITATION_REVOKED');
        if (invite.status !== 'accepted' && invite.expiresAt.getTime() <= now().getTime()) throw new InvitationError(410, 'Lời mời đã hết hạn. Hãy liên hệ người mời để gửi lại lời mời.', 'INVITATION_EXPIRED');
        if (invite.status !== 'pending' && invite.status !== 'accepted') throw invalidInvitation();
        const scope = scopeOf(invite);
        const resource = (await client.query(`SELECT name FROM ${tables(scope).resource} WHERE id=$1`, [scope.id])).rows[0];
        if (!resource) throw invalidInvitation();
        return { scopeType: scope.type, name: resource.name, role: invite.role, expiresAt: invite.expiresAt, requiresAuth: true, alreadyAccepted: invite.status === 'accepted' };
      });
    },
    async accept(token: string, actor: string) {
      return transaction(async client => {
        const found = await findToken(client, token); const scope = scopeOf(found);
        const resource = await lockScope(client, scope);
        const inviteRow = (await client.query<Invitation>(`SELECT ${columns} FROM invitations WHERE id=$1 AND ${tables(scope).key}=$2 FOR UPDATE`, [found.id, scope.id])).rows[0];
        if (!inviteRow) throw missing();
        const invite = inviteRow;
        const user = (await client.query('SELECT email FROM users WHERE id=$1', [actor])).rows[0];
        if (!user) throw new InvitationError(401, 'Unauthorized');
        if (invite.kind === 'email' && user.email.trim().toLowerCase() !== invite.email) throw new InvitationError(403,
          'Lời mời được gửi đến email khác. Hãy đăng nhập đúng tài khoản nhận lời mời hoặc liên hệ người mời.', 'INVITATION_ACCOUNT_MISMATCH');
        if (!linkInviteSchema(scope.type).safeParse({ role: invite.role }).success) throw invalidInvitation();
        const t = tables(scope);
        const previousAcceptance = (await client.query('SELECT 1 FROM invitation_acceptances WHERE invitation_id=$1 AND accepted_by_user_id=$2', [invite.id, actor])).rows.length > 0;
        if (previousAcceptance) {
          const membership = (await client.query(`SELECT role FROM ${t.members} WHERE ${t.key}=$1 AND user_id=$2`, [scope.id, actor])).rows[0];
          if (!membership) throw invalidInvitation();
          return { scopeType: scope.type, scopeId: scope.id, name: resource.name, role: membership.role };
        }
        if (!validInvitation(invite, now())) throw invalidInvitation();
        await client.query(`INSERT INTO ${t.members} (${t.key},user_id,role) VALUES ($1,$2,$3)
          ON CONFLICT (${t.key},user_id) DO NOTHING`, [scope.id, actor, invite.role]);
        const membership = (await client.query(`SELECT role FROM ${t.members} WHERE ${t.key}=$1 AND user_id=$2`, [scope.id, actor])).rows[0];
        const current = now();
        await client.query(`INSERT INTO invitation_acceptances (invitation_id,accepted_by_user_id,accepted_at)
          VALUES ($1,$2,$3) ON CONFLICT (invitation_id,accepted_by_user_id) DO NOTHING`, [invite.id, actor, current]);
        if (invite.kind === 'email') await client.query("UPDATE invitations SET status='accepted',accepted_at=$2,updated_at=$2 WHERE id=$1", [invite.id, current]);
        return { scopeType: scope.type, scopeId: scope.id, name: resource.name, role: membership.role };
      });
    },
  };
}
export type InvitationService = ReturnType<typeof createInvitationService>;
