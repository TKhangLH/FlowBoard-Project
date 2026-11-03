import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import type { BoardRole, BoardTarget } from './contracts.js';
import { createDbBoardReaders } from './repository.js';
import {
  BoardOperationError,
  notFound,
  type BoardOperationsRepository,
  type BoardSnapshotCardRecord,
  type BoardSnapshotListRecord,
  type BoardSnapshotRecord,
  type Operation,
} from './operations.js';
import { createFractionalCardKeyAllocator } from '../cards/card.allocator.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cardKeyAllocator = createFractionalCardKeyAllocator();
/** Construct a repository without opening a connection. Invalid UUID selectors
 * represent missing resources, avoiding PostgreSQL UUID cast errors. */
export function createBoardOperationsRepository(pool: Pick<Pool, 'connect'>): BoardOperationsRepository {
  return {
    async transaction(boardId, work) {
      if (!uuid.test(boardId)) throw notFound();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const board = (await client.query('SELECT id, name FROM boards WHERE id = $1 FOR UPDATE', [boardId])).rows[0] ?? null;
        const readers = createDbBoardReaders(client);
        const result = await work({
          ...readers,
          roles: { findRole: input => uuid.test(input.userId) ? readers.roles.findRole(input) : Promise.resolve(null) },
          resources: {
            findList: listId => uuid.test(listId) ? readers.resources.findList(listId) : Promise.resolve(null),
            findCard: cardId => uuid.test(cardId) ? readers.resources.findCard(cardId) : Promise.resolve(null),
          },
          findBoard: async id => id === boardId ? board : null,
          async readBoardSnapshot(resolvedBoardId: string, role: BoardRole): Promise<BoardSnapshotRecord> {
            if (!board || resolvedBoardId !== boardId) throw notFound();

            const metaRes = await client.query(
              'SELECT id, workspace_id AS "workspaceId", name, description, created_at AS "createdAt" FROM boards WHERE id = $1',
              [resolvedBoardId],
            );
            const meta = metaRes.rows[0] ?? board;

            const regRes = await client.query(
              "SELECT to_regclass('public.lists') AS lists_table, to_regclass('public.cards') AS cards_table",
            );
            const hasListsTable = Boolean(regRes.rows[0]?.lists_table);
            const hasCardsTable = Boolean(regRes.rows[0]?.cards_table);

            let lists: BoardSnapshotListRecord[] = [];
            if (hasListsTable) {
              const listsRes = await client.query(
                `SELECT id, title, position
                 FROM lists
                 WHERE board_id = $1
                 ORDER BY position ASC, created_at ASC, id ASC`,
                [resolvedBoardId],
              );

              const cardsByListId = new Map<string, BoardSnapshotCardRecord[]>();
              if (hasCardsTable && listsRes.rows.length > 0) {
                const cardsRes = await client.query(
                  `SELECT c.id, c.list_id AS "listId", c.title, c.position
                   FROM cards c
                   INNER JOIN lists l ON l.id = c.list_id
                   WHERE l.board_id = $1
                   ORDER BY c.position COLLATE "C" ASC, c.id ASC`,
                  [resolvedBoardId],
                );

                for (const row of cardsRes.rows) {
                  const listId = String(row.listId);
                  const bucket = cardsByListId.get(listId) ?? [];
                  bucket.push({
                    id: String(row.id),
                    title: String(row.title),
                    position: String(row.position),
                  });
                  cardsByListId.set(listId, bucket);
                }

                for (const bucket of cardsByListId.values()) {
                  bucket.sort((left, right) => {
                    const cmp = cardKeyAllocator.compare(left.position, right.position);
                    return cmp !== 0 ? cmp : left.id.localeCompare(right.id);
                  });
                }
              }

              lists = [...listsRes.rows]
                .sort((left, right) => Number(left.position ?? 0) - Number(right.position ?? 0))
                .map(row => {
                  const id = String(row.id);
                  return {
                    id,
                    title: String(row.title),
                    position: Number(row.position ?? 0),
                    cards: cardsByListId.get(id) ?? [],
                  };
                });
            }

            const createdAtValue = meta.createdAt instanceof Date
              ? meta.createdAt.toISOString()
              : typeof meta.createdAt === 'string'
                ? meta.createdAt
                : undefined;

            return {
              id: String(meta.id),
              name: String(meta.name),
              ...(typeof meta.workspaceId === 'string' ? { workspaceId: meta.workspaceId } : {}),
              ...(meta.description !== undefined ? { description: meta.description as string | null } : {}),
              ...(createdAtValue ? { createdAt: createdAtValue } : {}),
              role,
              lists,
            };
          },
          async execute(resolvedBoardId: string, target: BoardTarget, operation: Operation) {
            let sql: string;
            let params: unknown[];
            switch (operation.type) {
              case 'readBoard': return board;
              case 'deleteBoard': sql = 'DELETE FROM boards WHERE id = $1 RETURNING id'; params = [resolvedBoardId]; break;
              case 'addMember': {
                if (!uuid.test(operation.data.userId)) throw notFound();
                const user = await client.query('SELECT id FROM users WHERE id = $1', [operation.data.userId]);
                if (!user.rows.length) throw notFound();
                sql = 'INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (board_id, user_id) DO NOTHING RETURNING user_id AS "userId", role';
                params = [resolvedBoardId, operation.data.userId, operation.data.role]; break;
              }
              case 'changeRole': sql = 'UPDATE board_members SET role = $3 WHERE board_id = $1 AND user_id = $2 RETURNING user_id AS "userId", role'; params = [resolvedBoardId, operation.data.userId, operation.data.role]; break;
              case 'removeMember': sql = 'DELETE FROM board_members WHERE board_id = $1 AND user_id = $2 RETURNING user_id AS "userId"'; params = [resolvedBoardId, operation.data.userId]; break;
              case 'createList': sql = 'INSERT INTO lists (id, board_id, title) VALUES ($1, $2, $3) RETURNING id, board_id AS "boardId", title AS name'; params = [randomUUID(), resolvedBoardId, operation.data.name]; break;
              case 'updateList':
              case 'deleteList': {
                if (target.kind !== 'list') throw new BoardOperationError(400, 'Expected List');
                sql = operation.type === 'updateList'
                  ? 'UPDATE lists SET title = $3 WHERE id = $1 AND board_id = $2 RETURNING id, board_id AS "boardId", title AS name'
                  : 'DELETE FROM lists WHERE id = $1 AND board_id = $2 RETURNING id';
                params = [target.listId, resolvedBoardId];
                if (operation.type === 'updateList') params.push(operation.data.name);
                break;
              }
              case 'createCard': {
                if (target.kind !== 'list') throw new BoardOperationError(400, 'Expected List');
                sql = 'INSERT INTO cards (id, list_id, title) SELECT $1, id, $3 FROM lists WHERE id = $2 AND board_id = $4 RETURNING id, list_id AS "listId", title AS name, description';
                params = [randomUUID(), target.listId, operation.data.name, resolvedBoardId]; break;
              }
              case 'updateCard':
              case 'deleteCard': {
                if (target.kind !== 'card') throw new BoardOperationError(400, 'Expected Card');
                sql = operation.type === 'updateCard'
                  ? 'UPDATE cards SET description = $3 WHERE id = $1 AND list_id IN (SELECT id FROM lists WHERE board_id = $2) RETURNING id, list_id AS "listId", title AS name, description'
                  : 'DELETE FROM cards WHERE id = $1 AND list_id IN (SELECT id FROM lists WHERE board_id = $2) RETURNING id';
                params = [target.cardId, resolvedBoardId];
                if (operation.type === 'updateCard') params.push(operation.data.description);
                break;
              }
            }
            const row = (await client.query(sql, params)).rows[0];
            if (!row) {
              if (operation.type === 'addMember') throw new BoardOperationError(409, 'Already a Board member');
              throw notFound();
            }
            return row;
          },
        });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
  };
}
