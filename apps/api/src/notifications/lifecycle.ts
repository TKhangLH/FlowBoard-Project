import type { PoolClient } from 'pg';
import { formatCoalescedCommentMessage, mergeGroupActors, type NotificationGroupActor } from './coalesce.js';
import type { InAppNotificationPublisher } from './service.js';

type Transaction = Pick<PoolClient, 'query'>;

interface NotificationChange {
  id: string;
  user_id: string;
  revision: number;
}

const changedColumns = 'id, user_id, revision';

export async function lockNotificationCard(db: Transaction, cardId: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`notification-card:${cardId}`]);
}

export function createNotificationLifecycle(publisher: InAppNotificationPublisher) {
  return {
    lockCard: lockNotificationCard,

    async lockComment(db: Transaction, commentId: string): Promise<void> {
      const { rows } = await db.query<{ card_id: string }>('SELECT card_id FROM card_comments WHERE id = $1', [commentId]);
      if (rows[0]) await lockNotificationCard(db, rows[0].card_id);
    },

    async unassigned(db: Transaction, cardId: string, userId: string): Promise<NotificationChange[]> {
      const { rows } = await db.query<NotificationChange>(
        `UPDATE notifications SET invalidation_reason = 'assignment_removed', revision = revision + 1
         WHERE card_id = $1 AND user_id = $2 AND type = 'card_assigned' AND invalidation_reason IS NULL
         RETURNING ${changedColumns}`,
        [cardId, userId],
      );
      return rows;
    },

    async mentionsRemoved(db: Transaction, commentId: string, userIds: string[]): Promise<NotificationChange[]> {
      if (!userIds.length) return [];
      const { rows } = await db.query<NotificationChange>(
        `UPDATE notifications SET invalidation_reason = 'mention_removed', dedupe_key = NULL, revision = revision + 1
         WHERE comment_id = $1 AND user_id = ANY($2::uuid[]) AND type = 'comment_mention' AND invalidation_reason IS NULL
         RETURNING ${changedColumns}`,
        [commentId, userIds],
      );
      return rows;
    },

    async commentDeleted(db: Transaction, commentId: string): Promise<NotificationChange[]> {
      const mentions = await db.query<NotificationChange>(
        `UPDATE notifications SET invalidation_reason = 'comment_deleted', message = 'Bình luận đã bị xóa.',
           revision = revision + 1
         WHERE comment_id = $1 AND type = 'comment_mention' AND invalidation_reason IS DISTINCT FROM 'dismissed'
         RETURNING ${changedColumns}`,
        [commentId],
      );
      const groups = await db.query<{ id: string }>(
        `SELECT n.id FROM notifications n
         WHERE n.type = 'card_comment' AND n.invalidation_reason IS NULL
           AND (n.comment_id = $1 OR n.id IN (
             SELECT notification_id FROM notification_coalesced_events WHERE comment_id = $1
           ))
         ORDER BY n.id FOR UPDATE`,
        [commentId],
      );

      const changes = mentions.rows;
      for (const group of groups.rows) {
        const { rows: remaining } = await db.query<{
          id: string; user_id: string; name: string; content: string; title: string; created_at: Date;
        }>(
          `SELECT c.id, c.user_id, COALESCE(NULLIF(btrim(u.full_name), ''), split_part(u.email, '@', 1)) AS name,
                  c.content, cards.title, c.created_at
           FROM notification_coalesced_events e
           JOIN card_comments c ON c.id = e.comment_id
           JOIN cards ON cards.id = c.card_id
           LEFT JOIN users u ON u.id = c.user_id
           WHERE e.notification_id = $1 AND c.id <> $2
           ORDER BY c.created_at, c.id`,
          [group.id, commentId],
        );

        const latest = remaining.at(-1);
        const actors = remaining.reduce<NotificationGroupActor[]>((list, comment) => mergeGroupActors(list, {
          id: comment.user_id, name: comment.name || 'Thành viên FlowBoard',
        }), []);
        const message = latest ? formatCoalescedCommentMessage({
          actors, groupCount: remaining.length, cardTitle: latest.title, latestCommentContent: latest.content,
        }) : 'Bình luận đã bị xóa.';
        const updated = await db.query<NotificationChange>(
          `UPDATE notifications
           SET comment_id = $2, actor_user_id = $3, group_count = $4, group_actors = $5::jsonb,
               message = $6, invalidation_reason = $7, updated_at = COALESCE($8, updated_at), revision = revision + 1
           WHERE id = $1 RETURNING ${changedColumns}`,
          [group.id, latest?.id ?? null, latest?.user_id ?? null, remaining.length, JSON.stringify(actors),
            message, latest ? null : 'comment_deleted', latest?.created_at ?? null],
        );
        changes.push(...updated.rows);
      }
      return changes;
    },

    publish(changes: readonly NotificationChange[]): void {
      const users = new Map<string, Array<{ id: string; revision: number }>>();
      for (const change of changes) {
        const userChanges = users.get(change.user_id) ?? [];
        userChanges.push({ id: change.id, revision: change.revision });
        users.set(change.user_id, userChanges);
      }
      for (const [userId, items] of users) publisher.notifyUser(userId, { type: 'notification:changed', items });
    },
  };
}

export type NotificationLifecycle = ReturnType<typeof createNotificationLifecycle>;
