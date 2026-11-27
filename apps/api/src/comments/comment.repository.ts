import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { NotificationLifecycle } from '../notifications/lifecycle.js';
import { resolveMentions, escapeCommentHtml, notificationRecipients, type MentionDto, type MentionSelection } from './mention.js';
import {
  CommentError,
  getInitials,
  type CardCommentDto,
  type CommentAuthorDto,
  type CommentRepository,
  type UpdatedComment,
} from './comment.contracts.js';

export function createCommentPostgresRepository(
  pool: Pick<Pool, 'connect' | 'query'>,
  notificationLifecycle?: NotificationLifecycle,
): CommentRepository {
  async function replaceMentions(client: PoolClient, commentId: string, boardId: string, content: string, selections?: MentionSelection[], isEdit = false) {
    const members = await client.query(
      `SELECT u.id, COALESCE(NULLIF(u.full_name, ''), split_part(u.email, '@', 1)) AS "fullName"
       FROM board_members bm JOIN users u ON u.id = bm.user_id WHERE bm.board_id = $1 FOR SHARE OF bm`, [boardId]);
    const mentions = resolveMentions(content, members.rows, selections);
    const previous = isEdit || selections === undefined
      ? (await client.query<{ user_id: string | null; target_key: string; display_name: string }>(
        'SELECT user_id, target_key, display_name FROM comment_mentions WHERE comment_id = $1', [commentId],
      )).rows
      : [];
    if (selections === undefined) {
      // Retain previously resolved display snapshots after a member leaves or is deleted.
      // Never search users outside this Board to discover historical identities.
      const inactive = previous.filter(row => !members.rows.some(member => member.id === row.user_id));
      const historical = resolveMentions(content, inactive.map(row => ({ id: row.target_key, fullName: row.display_name })));
      for (const mention of historical) {
        if (mentions.some(current => mention.start < current.end && mention.end > current.start)) continue;
        const old = inactive.find(row => row.target_key === mention.userId)!;
        mentions.push({ ...mention, userId: old.user_id, isActive: false });
      }
      mentions.sort((a, b) => a.start - b.start);
    }
    await client.query('DELETE FROM comment_mentions WHERE comment_id = $1', [commentId]);
    const groups = new Map<string, MentionDto[]>();
    for (const mention of mentions) {
      const key = mention.userId ?? `inactive:${mention.displayName}`;
      groups.set(key, [...(groups.get(key) ?? []), mention]);
    }
    for (const [key, occurrences] of groups) {
      const mention = occurrences[0];
      await client.query(`INSERT INTO comment_mentions (comment_id, target_key, user_id, display_name, occurrences)
        VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [commentId, key, mention.userId, mention.displayName, JSON.stringify(occurrences.map(({ start, end }) => ({ start, end })))]);
    }
    return { mentions, previousUserIds: new Set(previous.flatMap(row => row.user_id === null ? [] : [row.user_id])) };
  }

  return {
    async getMentionSuggestions(cardId, callerId, query) {
      const card = await pool.query('SELECT l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = $1', [cardId]);
      if (!card.rows.length) throw new CommentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      const boardId = card.rows[0].board_id;
      const caller = await pool.query('SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2', [boardId, callerId]);
      if (!caller.rows.length || caller.rows[0].role === 'Observer') throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      // strpos treats %, _ and backslashes as literal search characters.
      const result = await pool.query(`SELECT u.id, COALESCE(NULLIF(u.full_name, ''), split_part(u.email, '@', 1)) AS "fullName"
        FROM board_members bm JOIN users u ON u.id = bm.user_id
        WHERE bm.board_id = $1 AND strpos(lower(COALESCE(NULLIF(u.full_name, ''), split_part(u.email, '@', 1))), lower($2)) > 0
        ORDER BY "fullName", u.id LIMIT 50`, [boardId, query]);
      return result.rows;
    },
    async getCardComments(cardId: string, callerId: string): Promise<CardCommentDto[]> {
      const cardRes = await pool.query(
        `SELECT c.id, l.board_id
         FROM cards c
         JOIN lists l ON l.id = c.list_id
         WHERE c.id = $1`,
        [cardId],
      );
      if (cardRes.rows.length === 0) {
        throw new CommentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      const boardId = cardRes.rows[0].board_id;

      const callerRes = await pool.query(
        'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
        [boardId, callerId],
      );
      if (callerRes.rows.length === 0) {
        throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const commentsRes = await pool.query(
        `SELECT cm.id, cm.card_id AS "cardId", cm.content, cm.created_at AS "createdAt", cm.updated_at AS "updatedAt",
                u.id AS "authorId", u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl"
         FROM card_comments cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.card_id = $1
         ORDER BY cm.created_at ASC`,
        [cardId],
      );

      const mentionRows = commentsRes.rows.length ? await pool.query(`
        SELECT m.comment_id, m.user_id, m.display_name, m.occurrences,
          (bm.user_id IS NOT NULL) AS active
        FROM comment_mentions m LEFT JOIN board_members bm ON bm.board_id = $2 AND bm.user_id = m.user_id
        WHERE m.comment_id = ANY($1::uuid[])`, [commentsRes.rows.map(row => row.id), boardId]) : { rows: [] };
      const mentionsByComment = new Map<string, MentionDto[]>();
      for (const mention of mentionRows.rows) {
        const ranges: MentionDto[] = mention.occurrences.map((range: { start: number; end: number }) => ({ ...range,
          userId: mention.user_id, displayName: mention.display_name, isActive: mention.active }));
        const existing = mentionsByComment.get(mention.comment_id) ?? [];
        existing.push(...ranges);
        mentionsByComment.set(mention.comment_id, existing);
      }
      for (const ranges of mentionsByComment.values()) ranges.sort((a, b) => a.start - b.start);
      return commentsRes.rows.map(row => {
        const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);
        const isEdited = updatedAt.getTime() > createdAt.getTime();

        const author: CommentAuthorDto = {
          id: row.authorId,
          fullName,
          email: row.email,
          avatarUrl: row.avatarUrl ?? null,
          initials: getInitials(fullName || row.email),
        };

        return {
          id: row.id,
          cardId: row.cardId,
          content: row.content,
          isEdited,
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
          author,
          contentHtml: escapeCommentHtml(row.content),
          mentions: mentionsByComment.get(row.id) ?? [],
        };
      });
    },

    async createComment(cardId: string, content: string, callerId: string, selections?: MentionSelection[]): Promise<CardCommentDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const cardRes = await client.query(
          `SELECT c.id, l.board_id
           FROM cards c
           JOIN lists l ON l.id = c.list_id
           WHERE c.id = $1
           FOR UPDATE`,
          [cardId],
        );
        if (cardRes.rows.length === 0) {
          throw new CommentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const boardId = cardRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0) {
          throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }
        if (callerRes.rows[0].role === 'Observer') {
          throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const newId = randomUUID();
        const insertRes = await client.query(
          `INSERT INTO card_comments (id, card_id, user_id, content, created_at, updated_at)
           VALUES ($1, $2, $3, $4, NOW(), NOW())
           RETURNING id, card_id AS "cardId", content, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [newId, cardId, callerId, content],
        );

        const { mentions } = await replaceMentions(client, newId, boardId, content, selections);
        const userRes = await client.query(
          'SELECT id, full_name AS "fullName", email, avatar_url AS "avatarUrl" FROM users WHERE id = $1',
          [callerId],
        );

        await client.query('COMMIT');

        const row = insertRes.rows[0];
        const userRow = userRes.rows[0] ?? { id: callerId, fullName: '', email: '', avatarUrl: null };
        const fullName = userRow.fullName || (userRow.email ? userRow.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);

        const author: CommentAuthorDto = {
          id: userRow.id,
          fullName,
          email: userRow.email,
          avatarUrl: userRow.avatarUrl ?? null,
          initials: getInitials(fullName || userRow.email),
        };

        return {
          id: row.id,
          cardId: row.cardId,
          content: row.content,
          isEdited: false,
          mentions,
          contentHtml: escapeCommentHtml(content),
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
          author,
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async updateComment(commentId: string, content: string, callerId: string, selections?: MentionSelection[]): Promise<UpdatedComment> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await notificationLifecycle?.lockComment(client, commentId);

        const cmRes = await client.query(
          `SELECT cm.id, cm.card_id, cm.user_id, cm.created_at, l.board_id
           FROM card_comments cm
           JOIN cards c ON c.id = cm.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE cm.id = $1
           FOR UPDATE`,
          [commentId],
        );
        if (cmRes.rows.length === 0) {
          throw new CommentError(404, 'COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.');
        }
        const commentRow = cmRes.rows[0];
        const boardId = commentRow.board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        if (commentRow.user_id !== callerId) {
          throw new CommentError(403, 'FORBIDDEN', 'Bạn không có quyền chỉnh sửa bình luận này.');
        }

        const updateRes = await client.query(
          `UPDATE card_comments
           SET content = $2, updated_at = NOW()
           WHERE id = $1
           RETURNING id, card_id AS "cardId", content, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [commentId, content],
        );

        const { mentions, previousUserIds } = await replaceMentions(client, commentId, boardId, content, selections, true);
        const currentRecipients = new Set(notificationRecipients(mentions, callerId));
        const newMentionUserIds = [...currentRecipients].filter(id => !previousUserIds.has(id));
        const removedMentionUserIds = [...previousUserIds].filter(id => !currentRecipients.has(id));
        const notificationChanges = await notificationLifecycle?.mentionsRemoved(client, commentId, removedMentionUserIds);
        const userRes = await client.query(
          'SELECT id, full_name AS "fullName", email, avatar_url AS "avatarUrl" FROM users WHERE id = $1',
          [callerId],
        );

        await client.query('COMMIT');
        if (notificationChanges) notificationLifecycle?.publish(notificationChanges);

        const row = updateRes.rows[0];
        const userRow = userRes.rows[0] ?? { id: callerId, fullName: '', email: '', avatarUrl: null };
        const fullName = userRow.fullName || (userRow.email ? userRow.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);

        const author: CommentAuthorDto = {
          id: userRow.id,
          fullName,
          email: userRow.email,
          avatarUrl: userRow.avatarUrl ?? null,
          initials: getInitials(fullName || userRow.email),
        };

        return {
          id: row.id,
          cardId: row.cardId,
          content: row.content,
          isEdited: true,
          mentions,
          newMentionUserIds,
          contentHtml: escapeCommentHtml(content),
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
          author,
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async deleteComment(commentId: string, callerId: string): Promise<void> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await notificationLifecycle?.lockComment(client, commentId);

        const cmRes = await client.query(
          `SELECT cm.id, cm.user_id, l.board_id
           FROM card_comments cm
           JOIN cards c ON c.id = cm.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE cm.id = $1
           FOR UPDATE`,
          [commentId],
        );
        if (cmRes.rows.length === 0) {
          throw new CommentError(404, 'COMMENT_NOT_FOUND', 'Không tìm thấy bình luận.');
        }
        const commentRow = cmRes.rows[0];
        const boardId = commentRow.board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new CommentError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const role = callerRes.rows[0].role;
        const isAuthor = commentRow.user_id === callerId;
        const isAdmin = role === 'Admin';

        if (!isAuthor && !isAdmin) {
          throw new CommentError(403, 'FORBIDDEN', 'Bạn không có quyền xóa bình luận này.');
        }

        const notificationChanges = await notificationLifecycle?.commentDeleted(client, commentId);
        await client.query('DELETE FROM card_comments WHERE id = $1', [commentId]);
        await client.query('COMMIT');
        if (notificationChanges) notificationLifecycle?.publish(notificationChanges);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
