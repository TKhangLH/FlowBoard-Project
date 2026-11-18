import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { createDbBoardReaders, type DbClient } from '../authorization/repository.js';
import { BoardAuthorizationError } from '../authorization/service.js';
import { canBoardAction } from '../authorization/policy.js';
import type { BoardRoleReader } from '../authorization/contracts.js';
import type {
  BoardAuthorization,
  ListAction,
  ListRecord,
  ListRepository,
  ListTransaction,
} from './list.repository.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createListPostgresRepository(pool: Pick<Pool, 'connect'>): ListRepository {
  return {
    async transaction<T>(work: (tx: ListTransaction) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const dbClient: DbClient = {
          query: (sqlText, params) => client.query(sqlText, params as unknown[]),
        };
        const readers = createDbBoardReaders(dbClient);

        const tx: ListTransaction & { readers: typeof readers } = {
          readers,
          async lockBoard(boardId: string): Promise<boolean> {
            if (!UUID_REGEX.test(boardId)) return false;
            const res = await client.query('SELECT id FROM boards WHERE id = $1 FOR UPDATE', [boardId]);
            return (res.rows?.length ?? 0) > 0;
          },
          async findList(boardId: string, listId: string): Promise<ListRecord | null> {
            if (!UUID_REGEX.test(boardId) || !UUID_REGEX.test(listId)) return null;
            const res = await client.query(
              `SELECT id, board_id AS "boardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"
               FROM lists
               WHERE id = $1 AND board_id = $2`,
              [listId, boardId],
            );
            const row = res.rows[0];
            if (!row) return null;
            return {
              id: row.id,
              boardId: row.boardId,
              title: row.title,
              position: Number(row.position),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async findListById(listId: string): Promise<ListRecord | null> {
            if (!UUID_REGEX.test(listId)) return null;
            const res = await client.query(
              `SELECT id, board_id AS "boardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"
               FROM lists
               WHERE id = $1`,
              [listId],
            );
            const row = res.rows[0];
            if (!row) return null;
            return {
              id: row.id,
              boardId: row.boardId,
              title: row.title,
              position: Number(row.position),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async titleExists(boardId: string, title: string, excludeListId?: string): Promise<boolean> {
            if (!UUID_REGEX.test(boardId)) return false;
            const trimmed = title.trim();
            if (excludeListId) {
              if (!UUID_REGEX.test(excludeListId)) return false;
              const res = await client.query(
                `SELECT 1 FROM lists WHERE board_id = $1 AND title = $2 AND id <> $3 LIMIT 1`,
                [boardId, trimmed, excludeListId],
              );
              return res.rows.length > 0;
            }
            const res = await client.query(
              `SELECT 1 FROM lists WHERE board_id = $1 AND title = $2 LIMIT 1`,
              [boardId, trimmed],
            );
            return res.rows.length > 0;
          },
          async getBoardListStats(boardId: string): Promise<{ count: number; maxPosition: number | null }> {
            if (!UUID_REGEX.test(boardId)) return { count: 0, maxPosition: null };
            const res = await client.query(
              `SELECT COUNT(*)::int AS count, MAX(position) AS max_pos FROM lists WHERE board_id = $1`,
              [boardId],
            );
            const row = res.rows[0];
            const count = Number(row?.count ?? 0);
            const maxPosition = row?.max_pos !== null && row?.max_pos !== undefined ? Number(row.max_pos) : null;
            return { count, maxPosition };
          },
          async createList(input: { boardId: string; title: string; position: number }): Promise<ListRecord> {
            const id = randomUUID();
            const res = await client.query(
              `INSERT INTO lists (id, board_id, title, position, created_at, updated_at)
               VALUES ($1, $2, $3, $4, NOW(), NOW())
               RETURNING id, board_id AS "boardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"`,
              [id, input.boardId, input.title.trim(), input.position],
            );
            const row = res.rows[0];
            return {
              id: row.id,
              boardId: row.boardId,
              title: row.title,
              position: Number(row.position),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async updateTitle(boardId: string, listId: string, title: string): Promise<ListRecord> {
            const res = await client.query(
              `UPDATE lists
               SET title = $3, updated_at = NOW()
               WHERE id = $1 AND board_id = $2
               RETURNING id, board_id AS "boardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"`,
              [listId, boardId, title.trim()],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: List does not exist or does not belong to the board');
            }
            return {
              id: row.id,
              boardId: row.boardId,
              title: row.title,
              position: Number(row.position),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async updateArchived(boardId: string, listId: string, isArchived: boolean): Promise<ListRecord> {
            const res = await client.query(
              `UPDATE lists
               SET is_archived = $3, updated_at = NOW()
               WHERE id = $1 AND board_id = $2
               RETURNING id, board_id AS "boardId", title, position, is_archived AS "isArchived", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [listId, boardId, isArchived],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: List does not exist or does not belong to the board');
            }
            await client.query(
              `UPDATE cards
               SET is_archived = $2, updated_at = NOW()
               WHERE list_id = $1`,
              [listId, isArchived],
            );
            return {
              id: row.id,
              boardId: row.boardId,
              title: row.title,
              position: Number(row.position),
              isArchived: Boolean(row.isArchived),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async countCards(boardId: string, listId: string): Promise<number> {
            if (!UUID_REGEX.test(boardId) || !UUID_REGEX.test(listId)) return 0;
            const res = await client.query(
              `SELECT COUNT(*)::int AS count FROM cards WHERE list_id = $1`,
              [listId],
            );
            return Number(res.rows[0]?.count ?? 0);
          },
          async deleteListAndCards(boardId: string, listId: string): Promise<void> {
            if (!UUID_REGEX.test(boardId) || !UUID_REGEX.test(listId)) {
              throw new Error('Invalid Board or List ID');
            }
            const listLock = await client.query(
              `SELECT id FROM lists WHERE id = $1 AND board_id = $2 FOR UPDATE`,
              [listId, boardId],
            );
            if (listLock.rows.length === 0) {
              throw new Error('Delete failed: List does not exist or does not belong to the board');
            }
            await client.query(`DELETE FROM lists WHERE id = $1 AND board_id = $2`, [listId, boardId]);
          },
          async deleteEmptyList(boardId: string, listId: string): Promise<'deleted' | 'not-empty'> {
            if (!UUID_REGEX.test(boardId) || !UUID_REGEX.test(listId)) return 'deleted';
            const listLock = await client.query(
              `SELECT id FROM lists WHERE id = $1 AND board_id = $2 FOR UPDATE`,
              [listId, boardId],
            );
            if (listLock.rows.length === 0) return 'deleted';
            const cardRes = await client.query(
              `SELECT COUNT(*)::int AS count FROM cards WHERE list_id = $1`,
              [listId],
            );
            const cardCount = Number(cardRes.rows[0]?.count ?? 0);
            if (cardCount > 0) {
              return 'not-empty';
            }
            await client.query(`DELETE FROM lists WHERE id = $1 AND board_id = $2`, [listId, boardId]);
            return 'deleted';
          },
        };

        const result = await work(tx);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback failure on closed/broken connection
        }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

export function createListBoardAuthorization(): BoardAuthorization {
  return {
    async assertPermission(tx: ListTransaction, input: {
      actorId: string;
      boardId: string;
      action: ListAction;
    }): Promise<void> {
      const readers = (tx as unknown as { readers?: { roles: BoardRoleReader } }).readers;
      if (!readers) {
        throw new BoardAuthorizationError(503);
      }
      if (!UUID_REGEX.test(input.actorId) || !UUID_REGEX.test(input.boardId)) {
        throw new BoardAuthorizationError(401);
      }
      const roleRecord = await readers.roles.findRole({ userId: input.actorId, boardId: input.boardId });
      if (!roleRecord) {
        throw new BoardAuthorizationError(403);
      }
      if (!canBoardAction(roleRecord.role, input.action)) {
        throw new BoardAuthorizationError(403);
      }
    },
  };
}
