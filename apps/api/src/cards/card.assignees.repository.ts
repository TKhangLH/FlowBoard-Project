import type { Pool } from 'pg';
import type { NotificationLifecycle } from '../notifications/lifecycle.js';
import {
  CardAssigneeError,
  getInitials,
  type AssignableMemberDto,
  type CardAssigneeDto,
  type CardAssigneeRepository,
} from './card.assignees.contracts.js';

export function createCardAssigneePostgresRepository(
  pool: Pick<Pool, 'connect' | 'query'>,
  notificationLifecycle?: NotificationLifecycle,
): CardAssigneeRepository {
  return {
    async getAssignableMembers(boardId: string, callerId: string): Promise<AssignableMemberDto[]> {
      const boardRes = await pool.query('SELECT id FROM boards WHERE id = $1', [boardId]);
      if (boardRes.rows.length === 0) {
        throw new CardAssigneeError(404, 'BOARD_NOT_FOUND', 'Không tìm thấy bảng.');
      }

      const callerRes = await pool.query(
        'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
        [boardId, callerId],
      );
      if (callerRes.rows.length === 0) {
        throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      const membersRes = await pool.query(
        `SELECT u.id, u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl", bm.role
         FROM board_members bm
         JOIN users u ON u.id = bm.user_id
         WHERE bm.board_id = $1
         ORDER BY bm.created_at ASC, u.full_name ASC`,
        [boardId],
      );

      return membersRes.rows.map(row => {
        const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
        return {
          id: row.id,
          fullName,
          email: row.email,
          role: row.role,
          avatarUrl: row.avatarUrl ?? null,
          initials: getInitials(fullName || row.email),
        };
      });
    },

    async assignMembers(
      cardId: string,
      userIds: string[],
      callerId: string,
    ): Promise<{ cardId: string; assignees: CardAssigneeDto[] }> {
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
          throw new CardAssigneeError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const boardId = cardRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0) {
          throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }
        const role = callerRes.rows[0].role;
        if (role === 'Observer') {
          throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const uniqueUserIds = Array.from(new Set(userIds));
        const membersRes = await client.query(
          'SELECT user_id FROM board_members WHERE board_id = $1 AND user_id = ANY($2::uuid[])',
          [boardId, uniqueUserIds],
        );
        const validMemberSet = new Set(membersRes.rows.map((r: { user_id: string }) => r.user_id));
        for (const uid of uniqueUserIds) {
          if (!validMemberSet.has(uid)) {
            throw new CardAssigneeError(400, 'USER_NOT_BOARD_MEMBER', 'Người dùng không thuộc bảng làm việc này.');
          }
        }

        for (const uid of uniqueUserIds) {
          await client.query(
            `INSERT INTO card_assignees (card_id, board_id, user_id, assigned_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (card_id, user_id) DO NOTHING`,
            [cardId, boardId, uid],
          );
        }

        const assigneesRes = await client.query(
          `SELECT u.id, u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl", ca.assigned_at
           FROM card_assignees ca
           JOIN users u ON u.id = ca.user_id
           WHERE ca.card_id = $1
           ORDER BY ca.assigned_at ASC, u.full_name ASC`,
          [cardId],
        );

        await client.query('COMMIT');

        const assignees: CardAssigneeDto[] = assigneesRes.rows.map(row => {
          const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
          return {
            id: row.id,
            fullName,
            email: row.email,
            avatarUrl: row.avatarUrl ?? null,
            initials: getInitials(fullName || row.email),
          };
        });

        return { cardId, assignees };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async unassignMember(
      cardId: string,
      userId: string,
      callerId: string,
    ): Promise<{ cardId: string; assignees: CardAssigneeDto[] }> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await notificationLifecycle?.lockCard(client, cardId);

        const cardRes = await client.query(
          `SELECT c.id, l.board_id
           FROM cards c
           JOIN lists l ON l.id = c.list_id
           WHERE c.id = $1
           FOR UPDATE`,
          [cardId],
        );
        if (cardRes.rows.length === 0) {
          throw new CardAssigneeError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const boardId = cardRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0) {
          throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }
        const role = callerRes.rows[0].role;
        if (role === 'Observer') {
          throw new CardAssigneeError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const removed = await client.query(
          'DELETE FROM card_assignees WHERE card_id = $1 AND user_id = $2',
          [cardId, userId],
        );
        const notificationChanges = removed.rowCount ? await notificationLifecycle?.unassigned(client, cardId, userId) : undefined;

        const assigneesRes = await client.query(
          `SELECT u.id, u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl", ca.assigned_at
           FROM card_assignees ca
           JOIN users u ON u.id = ca.user_id
           WHERE ca.card_id = $1
           ORDER BY ca.assigned_at ASC, u.full_name ASC`,
          [cardId],
        );

        await client.query('COMMIT');
        if (notificationChanges) notificationLifecycle?.publish(notificationChanges);

        const assignees: CardAssigneeDto[] = assigneesRes.rows.map(row => {
          const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
          return {
            id: row.id,
            fullName,
            email: row.email,
            avatarUrl: row.avatarUrl ?? null,
            initials: getInitials(fullName || row.email),
          };
        });

        return { cardId, assignees };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async getCardAssignees(cardId: string): Promise<CardAssigneeDto[]> {
      const res = await pool.query(
        `SELECT u.id, u.full_name AS "fullName", u.email, u.avatar_url AS "avatarUrl", ca.assigned_at
         FROM card_assignees ca
         JOIN users u ON u.id = ca.user_id
         WHERE ca.card_id = $1
         ORDER BY ca.assigned_at ASC, u.full_name ASC`,
        [cardId],
      );
      return res.rows.map(row => {
        const fullName = row.fullName || (row.email ? row.email.split('@')[0] : '');
        return {
          id: row.id,
          fullName,
          email: row.email,
          avatarUrl: row.avatarUrl ?? null,
          initials: getInitials(fullName || row.email),
        };
      });
    },
  };
}
