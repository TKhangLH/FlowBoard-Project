import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { createDbBoardReaders } from './repository.js';
import { BoardOperationError, notFound, type BoardOperationsRepository } from './operations.js';
import { BoardAuthorizationError } from './service.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
          async execute(resolvedBoardId, target, operation, actor) {
            let sql: string;
            let params: unknown[];
            switch (operation.type) {
              case 'readBoard': return board;
              case 'readTableViewPreferences': {
                if (!actor) throw new BoardAuthorizationError(401);
                const result = await client.query<{ hiddenColumns: string[] }>(
                  `SELECT COALESCE(settings->>'hiddenColumns', '[]')::jsonb AS "hiddenColumns"
                   FROM user_board_view_configs
                   WHERE board_id = $1 AND user_id = $2 AND view_type_id = 'table'`,
                  [resolvedBoardId, actor.userId],
                );
                return result.rows[0] ?? { hiddenColumns: [] };
              }
              case 'saveTableViewPreferences': {
                if (!actor) throw new BoardAuthorizationError(401);
                const result = await client.query<{ hiddenColumns: string[] }>(
                  `INSERT INTO user_board_view_configs (id, board_id, user_id, view_type_id, settings, is_last_active, updated_at)
                   VALUES (gen_random_uuid(), $1, $2, 'table', jsonb_build_object('hiddenColumns', $3::text[]), false, NOW())
                   ON CONFLICT (user_id, board_id, view_type_id) DO UPDATE
                     SET settings = jsonb_set(
                           user_board_view_configs.settings,
                           '{hiddenColumns}',
                           to_jsonb(EXCLUDED.settings->>'hiddenColumns')::jsonb
                         ),
                         updated_at = NOW()
                   RETURNING (settings->>'hiddenColumns')::jsonb AS "hiddenColumns"`,
                  [resolvedBoardId, actor.userId, operation.data.hiddenColumns],
                );
                const preferences = result.rows[0];
                if (!preferences) throw new Error('Table View preferences were not saved');
                return preferences;
              }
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
