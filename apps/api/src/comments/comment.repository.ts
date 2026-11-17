import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import {
  CommentError,
  getInitials,
  type CardCommentDto,
  type CommentAuthorDto,
  type CommentRepository,
} from './comment.contracts.js';

export function createCommentPostgresRepository(
  pool: Pick<Pool, 'connect' | 'query'>,
): CommentRepository {
  return {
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
                u.id AS "authorId", u.full_name AS "fullName", u.email
         FROM card_comments cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.card_id = $1
         ORDER BY cm.created_at ASC`,
        [cardId],
      );

      return commentsRes.rows.map(row => {
        const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);
        const isEdited = updatedAt.getTime() > createdAt.getTime();

        const author: CommentAuthorDto = {
          id: row.authorId,
          fullName,
          email: row.email,
          avatarUrl: null,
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
        };
      });
    },

    async createComment(cardId: string, content: string, callerId: string): Promise<CardCommentDto> {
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

        const userRes = await client.query(
          'SELECT id, full_name AS "fullName", email FROM users WHERE id = $1',
          [callerId],
        );

        await client.query('COMMIT');

        const row = insertRes.rows[0];
        const userRow = userRes.rows[0] ?? { id: callerId, fullName: '', email: '' };
        const fullName = userRow.fullName || (userRow.email ? userRow.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);

        const author: CommentAuthorDto = {
          id: userRow.id,
          fullName,
          email: userRow.email,
          avatarUrl: null,
          initials: getInitials(fullName || userRow.email),
        };

        return {
          id: row.id,
          cardId: row.cardId,
          content: row.content,
          isEdited: false,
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

    async updateComment(commentId: string, content: string, callerId: string): Promise<CardCommentDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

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

        const userRes = await client.query(
          'SELECT id, full_name AS "fullName", email FROM users WHERE id = $1',
          [callerId],
        );

        await client.query('COMMIT');

        const row = updateRes.rows[0];
        const userRow = userRes.rows[0] ?? { id: callerId, fullName: '', email: '' };
        const fullName = userRow.fullName || (userRow.email ? userRow.email.split('@')[0] : '');
        const createdAt = new Date(row.createdAt);
        const updatedAt = new Date(row.updatedAt);

        const author: CommentAuthorDto = {
          id: userRow.id,
          fullName,
          email: userRow.email,
          avatarUrl: null,
          initials: getInitials(fullName || userRow.email),
        };

        return {
          id: row.id,
          cardId: row.cardId,
          content: row.content,
          isEdited: true,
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

        await client.query('DELETE FROM card_comments WHERE id = $1', [commentId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
