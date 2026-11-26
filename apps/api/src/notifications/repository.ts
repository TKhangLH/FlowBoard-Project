import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  formatCoalescedCommentMessage,
  mergeGroupActors,
  parseGroupActors,
} from './coalesce.js';
import type {
  CoalesceCommentNotificationInput,
  CoalesceCommentNotificationResult,
  CreateInAppNotificationInput,
  DueSoonCandidate,
  InAppNotificationDto,
  InAppNotificationRepository,
  InAppNotificationType,
  InvitationTargetInfo,
  ListNotificationsQuery,
  ListNotificationsResult,
} from './contracts.js';

type Queryable = Pick<Pool, 'query'> & Partial<Pick<Pool, 'connect'>>;

interface NotificationDbRow {
  id: string;
  user_id: string;
  actor_user_id: string | null;
  type: string;
  title: string;
  message: string;
  board_id: string | null;
  card_id: string | null;
  comment_id: string | null;
  is_read: boolean;
  read_at: Date | string | null;
  created_at: Date | string;
  updated_at?: Date | string | null;
  group_count?: number | null;
  group_actors?: unknown;
}

const RETURNING_COLUMNS = `id, user_id, actor_user_id, type, title, message,
  board_id, card_id, comment_id, is_read, read_at, created_at, updated_at, group_count`;

function toDto(row: NotificationDbRow): InAppNotificationDto {
  const createdAt = new Date(row.created_at).toISOString();
  const updatedAt = row.updated_at ? new Date(row.updated_at).toISOString() : createdAt;
  return {
    id: row.id,
    userId: row.user_id,
    actorUserId: row.actor_user_id ?? null,
    type: row.type as InAppNotificationType,
    title: row.title,
    message: row.message,
    boardId: row.board_id ?? null,
    cardId: row.card_id ?? null,
    commentId: row.comment_id ?? null,
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt,
    updatedAt,
    groupCount: row.group_count ?? 1,
  };
}

async function withCoalesceTransaction<T>(
  pool: Queryable,
  lockKey: string,
  fn: (db: Pick<PoolClient, 'query'>) => Promise<T>,
): Promise<T> {
  if (typeof pool.connect !== 'function') {
    return fn(pool);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [lockKey]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function displayName(fullName: string | null | undefined, email: string | null | undefined): string {
  const trimmed = fullName?.trim();
  if (trimmed) return trimmed;
  if (email) return email.split('@')[0] || 'Thành viên FlowBoard';
  return 'Thành viên FlowBoard';
}

export function createInAppNotificationRepository(pool: Queryable): InAppNotificationRepository {
  return {
    async create(input: CreateInAppNotificationInput): Promise<InAppNotificationDto | null> {
      const id = randomUUID();
      const timestamp = input.now ?? new Date();
      const res = await pool.query<NotificationDbRow>(
        `INSERT INTO notifications (
           id, user_id, actor_user_id, type, title, message,
           board_id, card_id, comment_id, is_read, dedupe_key, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, $10, $11, $11)
         ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
         RETURNING ${RETURNING_COLUMNS}`,
        [
          id,
          input.userId,
          input.actorUserId ?? null,
          input.type,
          input.title,
          input.message,
          input.boardId ?? null,
          input.cardId ?? null,
          input.commentId ?? null,
          input.dedupeKey ?? null,
          timestamp,
        ],
      );
      return res.rows[0] ? toDto(res.rows[0]) : null;
    },

    async upsertCoalescedComment(
      input: CoalesceCommentNotificationInput,
    ): Promise<CoalesceCommentNotificationResult | null> {
      const lockKey = `${input.userId}:${input.cardId}`;
      const windowStart = new Date(input.now.getTime() - input.windowMs);

      return withCoalesceTransaction(pool, lockKey, async (db) => {
        const dup = await db.query<{ exists: number }>(
          'SELECT 1 AS exists FROM notifications WHERE dedupe_key = $1 LIMIT 1',
          [input.dedupeKey],
        );
        if (dup.rows.length > 0) {
          return null;
        }

        const existingRes = await db.query<NotificationDbRow>(
          `SELECT ${RETURNING_COLUMNS}, group_actors
           FROM notifications
           WHERE user_id = $1
             AND card_id = $2
             AND type = 'card_comment'
             AND is_read = false
             AND created_at >= $3
           ORDER BY created_at DESC, id DESC
           LIMIT 1
           FOR UPDATE`,
          [input.userId, input.cardId, windowStart],
        );

        const existing = existingRes.rows[0];
        if (existing) {
          let actors = parseGroupActors(existing.group_actors);
          if (actors.length === 0 && existing.actor_user_id) {
            actors = [{
              id: existing.actor_user_id,
              name: existing.actor_user_id === input.actorUserId ? input.actorName : 'Thành viên FlowBoard',
            }];
          }
          actors = mergeGroupActors(actors, { id: input.actorUserId, name: input.actorName });
          const nextCount = (Number(existing.group_count) || 1) + 1;
          const nextMessage = formatCoalescedCommentMessage({
            actors,
            groupCount: nextCount,
            cardTitle: input.cardTitle,
            latestCommentContent: input.commentContent,
          });

          const updatedRes = await db.query<NotificationDbRow>(
            `UPDATE notifications
             SET actor_user_id = $1,
                 comment_id = $2,
                 message = $3,
                 group_count = $4,
                 group_actors = $5::jsonb,
                 updated_at = $6
             WHERE id = $7
             RETURNING ${RETURNING_COLUMNS}`,
            [
              input.actorUserId,
              input.commentId,
              nextMessage,
              nextCount,
              JSON.stringify(actors),
              input.now,
              existing.id,
            ],
          );

          const updatedRow = updatedRes.rows[0];
          return updatedRow ? { notification: toDto(updatedRow), isGroupedUpdate: true, actors } : null;
        }

        const actors = [{ id: input.actorUserId, name: input.actorName }];
        const message = formatCoalescedCommentMessage({
          actors,
          groupCount: 1,
          cardTitle: input.cardTitle,
          latestCommentContent: input.commentContent,
        });
        const id = randomUUID();
        const insertRes = await db.query<NotificationDbRow>(
          `INSERT INTO notifications (
             id, user_id, actor_user_id, type, title, message,
             board_id, card_id, comment_id, is_read, dedupe_key,
             group_count, group_actors, created_at, updated_at
           )
           VALUES ($1, $2, $3, 'card_comment', 'Bình luận mới trên thẻ', $4, $5, $6, $7, false, $8, 1, $9::jsonb, $10, $10)
           ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
           RETURNING ${RETURNING_COLUMNS}`,
          [
            id,
            input.userId,
            input.actorUserId,
            message,
            input.boardId,
            input.cardId,
            input.commentId,
            input.dedupeKey,
            JSON.stringify(actors),
            input.now,
          ],
        );

        const insertedRow = insertRes.rows[0];
        return insertedRow ? { notification: toDto(insertedRow), isGroupedUpdate: false, actors } : null;
      });
    },

    async listByUser(userId: string, query: ListNotificationsQuery): Promise<ListNotificationsResult> {
      const status = query.status ?? 'all';
      const statusClause = status === 'unread'
        ? 'AND is_read = false'
        : status === 'read'
          ? 'AND is_read = true'
          : '';

      const itemsRes = await pool.query<NotificationDbRow>(
        `SELECT ${RETURNING_COLUMNS}
         FROM notifications
         WHERE user_id = $1 ${statusClause}
         ORDER BY COALESCE(updated_at, created_at) DESC, id DESC
         LIMIT $2 OFFSET $3`,
        [userId, query.limit, query.offset],
      );

      const countsRes = await pool.query<{ total: string; unread_count: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE true ${statusClause})::text AS total,
           COUNT(*) FILTER (WHERE is_read = false)::text AS unread_count
         FROM notifications
         WHERE user_id = $1`,
        [userId],
      );

      const total = Number(countsRes.rows[0]?.total ?? 0);
      const unreadCount = Number(countsRes.rows[0]?.unread_count ?? 0);
      const items = itemsRes.rows.map(toDto);

      return {
        items,
        total,
        unreadCount,
        limit: query.limit,
        offset: query.offset,
        hasMore: query.offset + items.length < total,
      };
    },

    async countUnread(userId: string): Promise<number> {
      const res = await pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM notifications WHERE user_id = $1 AND is_read = false',
        [userId],
      );
      return Number(res.rows[0]?.count ?? 0);
    },

    async markAsRead(userId: string, notificationId: string): Promise<InAppNotificationDto | null> {
      const res = await pool.query<NotificationDbRow>(
        `UPDATE notifications
         SET is_read = true, read_at = COALESCE(read_at, now())
         WHERE id = $1 AND user_id = $2
         RETURNING ${RETURNING_COLUMNS}`,
        [notificationId, userId],
      );
      return res.rows[0] ? toDto(res.rows[0]) : null;
    },

    async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
      const res = await pool.query<{ id: string }>(
        `UPDATE notifications
         SET is_read = true, read_at = now()
         WHERE user_id = $1 AND is_read = false
         RETURNING id`,
        [userId],
      );
      return { updatedCount: res.rows.length };
    },

    async findInvitationTarget(
      scopeType: 'board' | 'workspace',
      scopeId: string,
      inviteeEmail: string,
      actorUserId: string,
    ): Promise<InvitationTargetInfo | null> {
      const normalized = inviteeEmail.trim().toLowerCase();
      const userRes = await pool.query<{ id: string; email: string }>(
        'SELECT id, email FROM users WHERE lower(btrim(email)) = $1 LIMIT 1',
        [normalized],
      );
      const targetUser = userRes.rows[0];
      if (!targetUser || targetUser.id === actorUserId) return null;

      const actorRes = await pool.query<{ full_name: string | null; email: string | null }>(
        'SELECT full_name, email FROM users WHERE id = $1',
        [actorUserId],
      );
      const resourceSql = scopeType === 'board'
        ? 'SELECT name FROM boards WHERE id = $1'
        : 'SELECT name FROM workspaces WHERE id = $1';
      const resourceRes = await pool.query<{ name: string }>(resourceSql, [scopeId]);
      const resourceName = resourceRes.rows[0]?.name;
      if (!resourceName) return null;

      return {
        userId: targetUser.id,
        email: targetUser.email,
        actorName: displayName(actorRes.rows[0]?.full_name, actorRes.rows[0]?.email),
        resourceName,
      };
    },

    async findDueSoonCandidates(windowStart: Date, windowEnd: Date): Promise<DueSoonCandidate[]> {
      const res = await pool.query<{
        card_id: string;
        board_id: string;
        card_title: string;
        board_name: string;
        due_date: Date | string;
        recipient_user_id: string;
        recipient_email: string;
        email_enabled: boolean;
      }>(
        `SELECT c.id AS card_id,
                b.id AS board_id,
                c.title AS card_title,
                b.name AS board_name,
                c.due_date,
                u.id AS recipient_user_id,
                u.email AS recipient_email,
                COALESCE(p.due_soon, true) AS email_enabled
         FROM cards c
         JOIN lists l ON l.id = c.list_id
         JOIN boards b ON b.id = l.board_id
         JOIN card_assignees ca ON ca.card_id = c.id
         JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = ca.user_id
         JOIN users u ON u.id = ca.user_id
         LEFT JOIN email_notification_preferences p ON p.user_id = u.id
         WHERE c.due_date IS NOT NULL
           AND c.due_date > $1
           AND c.due_date <= $2
           AND COALESCE(c.is_archived, false) = false
           AND COALESCE(l.is_archived, false) = false
           AND COALESCE(b.is_archived, false) = false`,
        [windowStart, windowEnd],
      );

      return res.rows.map(row => ({
        cardId: row.card_id,
        boardId: row.board_id,
        cardTitle: row.card_title,
        boardName: row.board_name,
        dueDate: new Date(row.due_date),
        recipientUserId: row.recipient_user_id,
        recipientEmail: row.recipient_email,
        emailEnabled: Boolean(row.email_enabled),
      }));
    },
  };
}
