import type { Pool } from 'pg';
import type { EmailCommand } from '../email/contracts.js';
import type {
  CardNotificationContext,
  EmailNotificationPreferencesDto,
  EmailNotificationRepository,
  NotificationRecipient,
  UpdateEmailNotificationPreferencesInput,
} from './contracts.js';

type Queryable = Pick<Pool, 'query'>;

const DEFAULT_PREFERENCES: EmailNotificationPreferencesDto = {
  cardAssigned: true,
  cardComment: true,
  commentMention: true,
  updatedAt: null,
};

function toPreferencesDto(row: {
  card_assigned: boolean;
  card_comment: boolean;
  comment_mention: boolean;
  updated_at: Date | string | null;
}): EmailNotificationPreferencesDto {
  return {
    cardAssigned: Boolean(row.card_assigned),
    cardComment: Boolean(row.card_comment),
    commentMention: Boolean(row.comment_mention),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function displayName(fullName: string | null | undefined, email: string | null | undefined): string {
  const trimmed = fullName?.trim();
  if (trimmed) return trimmed;
  if (email) return email.split('@')[0] || 'Thành viên FlowBoard';
  return 'Thành viên FlowBoard';
}

async function loadActiveCardMeta(pool: Queryable, cardId: string, actorUserId: string) {
  const cardRes = await pool.query<{
    card_id: string;
    card_title: string;
    board_id: string;
    board_name: string;
  }>(
    `SELECT c.id AS card_id, c.title AS card_title, b.id AS board_id, b.name AS board_name
     FROM cards c
     JOIN lists l ON l.id = c.list_id
     JOIN boards b ON b.id = l.board_id
     WHERE c.id = $1
       AND COALESCE(c.is_archived, false) = false
       AND COALESCE(l.is_archived, false) = false
       AND COALESCE(b.is_archived, false) = false`,
    [cardId],
  );
  if (cardRes.rows.length === 0) return null;

  const actorRes = await pool.query<{ full_name: string | null; email: string | null }>(
    'SELECT full_name, email FROM users WHERE id = $1',
    [actorUserId],
  );
  const actor = actorRes.rows[0];

  return {
    cardId: cardRes.rows[0].card_id,
    boardId: cardRes.rows[0].board_id,
    cardTitle: cardRes.rows[0].card_title,
    boardName: cardRes.rows[0].board_name,
    actorName: displayName(actor?.full_name, actor?.email),
  };
}

export function createEmailNotificationRepository(pool: Queryable): EmailNotificationRepository {
  return {
    async getPreferences(userId: string): Promise<EmailNotificationPreferencesDto> {
      const res = await pool.query<{
        card_assigned: boolean;
        card_comment: boolean;
        comment_mention: boolean;
        updated_at: Date | string | null;
      }>(
        `SELECT card_assigned, card_comment, comment_mention, updated_at
         FROM email_notification_preferences
         WHERE user_id = $1`,
        [userId],
      );
      if (res.rows.length === 0) return { ...DEFAULT_PREFERENCES };
      return toPreferencesDto(res.rows[0]);
    },

    async updatePreferences(
      userId: string,
      input: UpdateEmailNotificationPreferencesInput,
    ): Promise<EmailNotificationPreferencesDto> {
      const res = await pool.query<{
        card_assigned: boolean;
        card_comment: boolean;
        comment_mention: boolean;
        updated_at: Date | string | null;
      }>(
        `INSERT INTO email_notification_preferences (
           user_id, card_assigned, card_comment, comment_mention, updated_at
         )
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id) DO UPDATE SET
           card_assigned = COALESCE($5, email_notification_preferences.card_assigned),
           card_comment = COALESCE($6, email_notification_preferences.card_comment),
           comment_mention = COALESCE($7, email_notification_preferences.comment_mention),
           updated_at = now()
         RETURNING card_assigned, card_comment, comment_mention, updated_at`,
        [
          userId,
          input.cardAssigned ?? true,
          input.cardComment ?? true,
          input.commentMention ?? true,
          input.cardAssigned ?? null,
          input.cardComment ?? null,
          input.commentMention ?? null,
        ],
      );
      return toPreferencesDto(res.rows[0]);
    },

    async findCardAssignedContext(
      cardId: string,
      assignedUserIds: readonly string[],
      actorUserId: string,
    ): Promise<CardNotificationContext | null> {
      const targets = [...new Set(assignedUserIds)].filter(id => id !== actorUserId);
      if (targets.length === 0) return null;

      const meta = await loadActiveCardMeta(pool, cardId, actorUserId);
      if (!meta) return null;

      const recipientsRes = await pool.query<{
        user_id: string;
        email: string;
        full_name: string | null;
        email_enabled: boolean;
      }>(
        `SELECT u.id AS user_id, u.email, u.full_name,
                COALESCE(p.card_assigned, true) AS email_enabled
         FROM users u
         JOIN board_members bm ON bm.user_id = u.id AND bm.board_id = $1
         LEFT JOIN email_notification_preferences p ON p.user_id = u.id
         WHERE u.id = ANY($2::uuid[])
           AND u.id <> $3`,
        [meta.boardId, targets, actorUserId],
      );

      const recipients: NotificationRecipient[] = recipientsRes.rows.map(row => ({
        userId: row.user_id,
        email: row.email,
        fullName: displayName(row.full_name, row.email),
        emailEnabled: Boolean(row.email_enabled),
      }));

      return { ...meta, recipients };
    },

    async findCardCommentContext(
      cardId: string,
      actorUserId: string,
    ): Promise<CardNotificationContext | null> {
      const meta = await loadActiveCardMeta(pool, cardId, actorUserId);
      if (!meta) return null;

      const recipientsRes = await pool.query<{
        user_id: string;
        email: string;
        full_name: string | null;
        email_enabled: boolean;
      }>(
        `SELECT DISTINCT u.id AS user_id, u.email, u.full_name,
                COALESCE(p.card_comment, true) AS email_enabled
         FROM card_assignees ca
         JOIN users u ON u.id = ca.user_id
         JOIN board_members bm ON bm.board_id = $1 AND bm.user_id = u.id
         LEFT JOIN email_notification_preferences p ON p.user_id = u.id
         WHERE ca.card_id = $2
           AND u.id <> $3`,
        [meta.boardId, cardId, actorUserId],
      );

      const recipients: NotificationRecipient[] = recipientsRes.rows.map(row => ({
        userId: row.user_id,
        email: row.email,
        fullName: displayName(row.full_name, row.email),
        emailEnabled: Boolean(row.email_enabled),
      }));

      return { ...meta, recipients };
    },

    async findCommentMentionContext(
      cardId: string,
      mentionedUserIds: readonly string[],
      actorUserId: string,
    ): Promise<CardNotificationContext | null> {
      const targets = [...new Set(mentionedUserIds)].filter(id => id !== actorUserId);
      if (targets.length === 0) return null;

      const meta = await loadActiveCardMeta(pool, cardId, actorUserId);
      if (!meta) return null;

      const recipientsRes = await pool.query<{
        user_id: string;
        email: string;
        full_name: string | null;
        email_enabled: boolean;
      }>(
        `SELECT u.id AS user_id, u.email, u.full_name,
                COALESCE(p.comment_mention, true) AS email_enabled
         FROM users u
         JOIN board_members bm ON bm.user_id = u.id AND bm.board_id = $1
         LEFT JOIN email_notification_preferences p ON p.user_id = u.id
         WHERE u.id = ANY($2::uuid[])
           AND u.id <> $3`,
        [meta.boardId, targets, actorUserId],
      );

      const recipients: NotificationRecipient[] = recipientsRes.rows.map(row => ({
        userId: row.user_id,
        email: row.email,
        fullName: displayName(row.full_name, row.email),
        emailEnabled: Boolean(row.email_enabled),
      }));

      return { ...meta, recipients };
    },

    async canDeliverNotification(command: EmailCommand): Promise<{ allow: boolean; code?: string }> {
      if (
        command.type !== 'card_assigned'
        && command.type !== 'card_comment'
        && command.type !== 'comment_mention'
        && command.type !== 'card_due_soon'
      ) {
        return { allow: true };
      }

      const cardRes = await pool.query<{
        board_id: string;
        card_archived: boolean;
        list_archived: boolean;
        board_archived: boolean;
      }>(
        `SELECT b.id AS board_id,
                COALESCE(c.is_archived, false) AS card_archived,
                COALESCE(l.is_archived, false) AS list_archived,
                COALESCE(b.is_archived, false) AS board_archived
         FROM cards c
         JOIN lists l ON l.id = c.list_id
         JOIN boards b ON b.id = l.board_id
         WHERE c.id = $1`,
        [command.cardId],
      );
      const cardRow = cardRes.rows[0];
      if (!cardRow || cardRow.card_archived || cardRow.list_archived || cardRow.board_archived) {
        return { allow: false, code: 'CARD_UNAVAILABLE' };
      }

      const memberRes = await pool.query<{ user_id: string }>(
        'SELECT user_id FROM board_members WHERE board_id = $1 AND user_id = $2',
        [cardRow.board_id, command.recipientUserId],
      );
      if (memberRes.rows.length === 0) {
        return { allow: false, code: 'RECIPIENT_NOT_MEMBER' };
      }

      const prefRes = await pool.query<{
        card_assigned: boolean;
        card_comment: boolean;
        comment_mention: boolean;
        due_soon?: boolean;
      }>(
        `SELECT card_assigned, card_comment, comment_mention, due_soon
         FROM email_notification_preferences
         WHERE user_id = $1`,
        [command.recipientUserId],
      );
      const pref = prefRes.rows[0];
      if (pref) {
        if (command.type === 'card_assigned' && !pref.card_assigned) {
          return { allow: false, code: 'PREFERENCE_DISABLED' };
        }
        if (command.type === 'card_comment' && !pref.card_comment) {
          return { allow: false, code: 'PREFERENCE_DISABLED' };
        }
        if (command.type === 'comment_mention' && !pref.comment_mention) {
          return { allow: false, code: 'PREFERENCE_DISABLED' };
        }
        if (command.type === 'card_due_soon' && pref.due_soon === false) {
          return { allow: false, code: 'PREFERENCE_DISABLED' };
        }
      }

      return { allow: true };
    },
  };
}
