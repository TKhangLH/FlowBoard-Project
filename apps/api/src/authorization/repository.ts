/** PBI-009 / Issue #45 — Repository DB thật cho phân quyền Board.
 *
 * Module này triển khai BoardRoleReader và BoardResourceReader dựa trên SQL.
 * Không đọc file .env và không thêm dependency auth/DB (pg/drizzle). Thay vào
 * đó nó yêu cầu một DbClient tối thiểu; đội ngũ thay thế bằng pg Pool khi driver
 * và kết nối PostgreSQL được bổ sung vào main. Xem chi tiết tại
 * docs/board-permissions.md (phần của Thuật, chờ lead review và infra DB).
 */

import type { BoardRoleReader, BoardResourceReader } from './contracts.js';

/** Hình thú contract client CSDL cần có. pg Pool.query đã có hình dạng tương
 *  tự ({ rows }); một adapter mỏng sẽ ánh xạ khi tích hợp thật. */
export interface DbClient {
  query(sql: string, params?: readonly unknown[]): Promise<{ rows: unknown[] }>;
}

type DbRoleRow = { user_id: string; board_id: string; role: string };
type DbListRow = { id: string; board_id: string };
type DbCardRow = { id: string; list_id: string };

function asRoleRow(value: unknown): DbRoleRow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.user_id !== 'string' || typeof row.board_id !== 'string' || typeof row.role !== 'string') {
    return null;
  }
  return row as DbRoleRow;
}

function normalizeRole(role: unknown): 'Admin' | 'Member' | 'Observer' | null {
  if (role === 'Admin' || role === 'Member' || role === 'Observer') return role;
  return null;
}

function firstRow<T>(result: { rows: unknown[] }): T | null {
  const rows = result.rows ?? [];
  return rows.length > 0 ? (rows[0] as T) : null;
}

/** Tạo reader thật truy vấn PostgreSQL qua DbClient. */
export function createDbBoardReaders(db: DbClient): {
  roles: BoardRoleReader;
  resources: BoardResourceReader;
} {
  const roles: BoardRoleReader = {
    async findRole(input) {
      const { userId, boardId } = input;
      const result = await db.query(
        `SELECT user_id, board_id, role
         FROM board_members
         WHERE user_id = $1 AND board_id = $2`,
        [userId, boardId]
      );
      const row = asRoleRow(firstRow<DbRoleRow>(result));
      if (!row) return null;
      const role = normalizeRole(row.role);
      if (!role) return null;
      return { userId: row.user_id, boardId: row.board_id, role };
    },
  };

  const resources: BoardResourceReader = {
    async findList(listId) {
      const result = await db.query(
        `SELECT id, board_id FROM lists WHERE id = $1`,
        [listId]
      );
      const row = firstRow<DbListRow>(result);
      return row ? { id: row.id, boardId: row.board_id } : null;
    },
    async findCard(cardId) {
      const result = await db.query(
        `SELECT id, list_id FROM cards WHERE id = $1`,
        [cardId]
      );
      const row = firstRow<DbCardRow>(result);
      return row ? { id: row.id, listId: row.list_id } : null;
    },
  };

  return { roles, resources };
}
