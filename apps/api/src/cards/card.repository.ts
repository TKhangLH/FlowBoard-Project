import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { createDbBoardReaders, type DbClient } from '../authorization/repository.js';
import type {
  CardCreateRepository,
  CardMoveRepository,
  CardRecord,
} from './card.contracts.js';
import type { CardMoveTransaction } from './card.contracts.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createCardPostgresRepository(
  pool: Pick<Pool, 'connect'>,
): CardCreateRepository<string> & CardMoveRepository<string> & {
  transaction<T>(work: (tx: CardMoveTransaction<string>) => Promise<T>): Promise<T>;
} {
  return {
    async transaction<T>(work: (tx: CardMoveTransaction<string>) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const dbClient: DbClient = {
          query: (sqlText, params) => client.query(sqlText, params as unknown[]),
        };
        const readers = createDbBoardReaders(dbClient);

        const tx: CardMoveTransaction<string> = {
          roles: {
            findRole: async input => {
              if (!UUID_REGEX.test(input.userId) || !UUID_REGEX.test(input.boardId)) return null;
              return readers.roles.findRole(input);
            },
          },
          resources: {
            findList: async listId => {
              if (!UUID_REGEX.test(listId)) return null;
              return readers.resources.findList(listId);
            },
            findCard: async cardId => {
              if (!UUID_REGEX.test(cardId)) return null;
              return readers.resources.findCard(cardId);
            },
          },
          lockBoard: async (boardId: string): Promise<boolean> => {
            if (!UUID_REGEX.test(boardId)) return false;
            const res = await client.query('SELECT id FROM boards WHERE id = $1 FOR UPDATE', [boardId]);
            return (res.rows?.length ?? 0) > 0;
          },
          getCardStats: async (boardId: string, listId: string): Promise<{ count: number; lastKey: string | null }> => {
            if (!UUID_REGEX.test(boardId) || !UUID_REGEX.test(listId)) {
              return { count: -1, lastKey: null };
            }
            // Lock list row under the Board lock to serialize card mutations and guard against list deletion races
            const listRow = await client.query('SELECT id FROM lists WHERE id = $1 AND board_id = $2 FOR UPDATE', [listId, boardId]);
            if ((listRow.rows?.length ?? 0) === 0) {
              return { count: -1, lastKey: null };
            }
            const res = await client.query(
              `SELECT COUNT(*)::int AS count, MAX(position COLLATE "C") AS last_key
               FROM cards
               WHERE list_id = $1`,
              [listId],
            );
            const row = res.rows[0];
            const count = Number(row?.count ?? 0);
            const lastKey = (row?.last_key as string | null | undefined) ?? null;
            return { count, lastKey };
          },
          insertCard: async (input: { boardId: string; listId: string; title: string; position: string; dueDate?: Date }): Promise<CardRecord<string>> => {
            const id = randomUUID();
            const res = await client.query(
              `INSERT INTO cards (id, list_id, title, position, due_date, created_at, updated_at)
               SELECT $1, id, $3, $4, $6, NOW(), NOW()
               FROM lists
               WHERE id = $2 AND board_id = $5
               RETURNING id, list_id AS "listId", title, description, position, due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [id, input.listId, input.title, input.position, input.boardId, input.dueDate ?? null],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Insert failed: List does not exist or does not belong to the board');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              description: row.description ?? null,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          async getCopyPositions(boardId, listId) {
            const list = await client.query(`SELECT l.id FROM lists l JOIN boards b ON b.id = l.board_id
              WHERE l.id = $1 AND b.id = $2 AND NOT l.is_archived AND NOT b.is_archived FOR UPDATE OF l`, [listId, boardId]);
            if (!list.rows.length) return null;
            const result = await client.query<{ position: string; isArchived: boolean }>(
              'SELECT position, is_archived AS "isArchived" FROM cards WHERE list_id = $1 ORDER BY position COLLATE "C"', [listId]);
            return result.rows;
          },
          async insertCardCopy(input) {
            const id = randomUUID();
            const result = await client.query<CardRecord<string>>(`
              INSERT INTO cards (id, list_id, title, description, position, due_date)
              SELECT $1, dst.id, $3, src.description, $4, src.due_date
              FROM cards src JOIN lists source_list ON source_list.id = src.list_id
              JOIN lists dst ON dst.id = $2 AND dst.board_id = $5
              WHERE src.id = $6 AND source_list.board_id = $7 AND NOT src.is_archived AND NOT source_list.is_archived
              RETURNING id, list_id AS "listId", title, description, position, due_date AS "dueDate",
                        created_at AS "createdAt", updated_at AS "updatedAt"`,
            [id, input.listId, input.title, input.position, input.boardId, input.sourceId, input.sourceBoardId]);
            const card = result.rows[0];
            if (!card) return null;
            const sameBoard = input.boardId === input.sourceBoardId;
            const labelIds: string[] = [];
            if (sameBoard) {
              const copied = await client.query<{ label_id: string }>(`INSERT INTO card_labels (card_id, label_id)
                SELECT $1, cl.label_id FROM card_labels cl JOIN labels l ON l.id = cl.label_id AND l.board_id = $3
                WHERE cl.card_id = $2 RETURNING label_id`, [id, input.sourceId, input.boardId]);
              labelIds.push(...copied.rows.map(row => row.label_id));
            }
            if (input.keepComments) {
              await client.query(`WITH comments AS MATERIALIZED (
                  SELECT id, gen_random_uuid() AS copy_id, user_id, content, created_at, updated_at
                  FROM card_comments WHERE card_id = $2
                ), copies AS (
                  INSERT INTO card_comments (id, card_id, user_id, content, created_at, updated_at)
                  SELECT copy_id, $1, user_id, content, created_at, updated_at FROM comments RETURNING id
                )
                INSERT INTO comment_mentions (comment_id, target_key, user_id, display_name, occurrences)
                SELECT c.copy_id, m.target_key, m.user_id, m.display_name, m.occurrences
                FROM comments c JOIN copies ON copies.id = c.copy_id JOIN comment_mentions m ON m.comment_id = c.id
                WHERE $3::boolean`, [id, input.sourceId, sameBoard]);
            }
            return { card, labelIds };
          },
          updateTitle: async (cardId: string, title: string): Promise<CardRecord<string>> => {
            if (!UUID_REGEX.test(cardId)) {
              throw new Error('Invalid card ID');
            }
            const res = await client.query(
              `UPDATE cards
               SET title = $2, updated_at = NOW()
               WHERE id = $1
               RETURNING id, list_id AS "listId", title, description, position, due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [cardId, title.trim()],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: Card does not exist');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              description: row.description ?? null,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          updateDescription: async (cardId: string, description: string): Promise<CardRecord<string>> => {
            if (!UUID_REGEX.test(cardId)) {
              throw new Error('Invalid card ID');
            }
            const res = await client.query(
              `UPDATE cards
               SET description = $2, updated_at = NOW()
               WHERE id = $1
               RETURNING id, list_id AS "listId", title, description, position, due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [cardId, description],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: Card does not exist');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              description: row.description ?? null,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          moveCard: async (input: { cardId: string; listId: string; position: string }): Promise<CardRecord<string>> => {
            if (!UUID_REGEX.test(input.cardId) || !UUID_REGEX.test(input.listId)) {
              throw new Error('Invalid card or list ID');
            }
            const res = await client.query(
              `UPDATE cards
               SET list_id = $2, position = $3, updated_at = NOW()
               WHERE id = $1
               RETURNING id, list_id AS "listId", title, description, position, due_date AS "dueDate", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [input.cardId, input.listId, input.position],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: Card does not exist');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              description: row.description ?? null,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          updateDueDate: async (cardId: string, dueDate: Date | null): Promise<CardRecord<string> & { listTitle?: string }> => {
            if (!UUID_REGEX.test(cardId)) {
              throw new Error('Invalid card ID');
            }
            const res = await client.query(
              `UPDATE cards
               SET due_date = $2, updated_at = NOW()
               FROM lists
               WHERE cards.id = $1 AND cards.list_id = lists.id
               RETURNING cards.id, cards.list_id AS "listId", cards.title, cards.position, cards.due_date AS "dueDate", lists.title AS "listTitle", cards.created_at AS "createdAt", cards.updated_at AS "updatedAt"`,
              [cardId, dueDate],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: Card does not exist');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              listTitle: row.listTitle,
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
          },
          deleteArchivedCard: async (cardId: string, boardId: string): Promise<boolean> => {
            const result = await client.query(
              `DELETE FROM cards c USING lists l
               WHERE c.id = $1 AND c.is_archived = TRUE AND c.list_id = l.id AND l.board_id = $2
               RETURNING c.id`,
              [cardId, boardId],
            );
            return result.rows.length > 0;
          },
          updateArchived: async (cardId: string, isArchived: boolean): Promise<CardRecord<string>> => {
            if (!UUID_REGEX.test(cardId)) {
              throw new Error('Invalid card ID');
            }
            const res = await client.query(
              `UPDATE cards
               SET is_archived = $2, updated_at = NOW()
               WHERE id = $1
               RETURNING id, list_id AS "listId", title, position, due_date AS "dueDate", is_archived AS "isArchived", created_at AS "createdAt", updated_at AS "updatedAt"`,
              [cardId, isArchived],
            );
            const row = res.rows[0];
            if (!row) {
              throw new Error('Update failed: Card does not exist');
            }
            return {
              id: row.id,
              listId: row.listId,
              title: row.title,
              position: row.position,
              dueDate: row.dueDate ? new Date(row.dueDate) : null,
              isArchived: Boolean(row.isArchived),
              createdAt: new Date(row.createdAt),
              updatedAt: new Date(row.updatedAt),
            };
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
