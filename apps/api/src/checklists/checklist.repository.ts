import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import {
  calculateProgress,
  ChecklistError,
  type CardChecklistsResponseDto,
  type ChecklistDto,
  type ChecklistItemDto,
  type ChecklistItemUpdateResponseDto,
  type ChecklistRepository,
  type ChecklistSummaryDto,
} from './checklist.contracts.js';

export function createChecklistPostgresRepository(
  pool: Pick<Pool, 'connect' | 'query'>,
): ChecklistRepository {
  return {
    async getCardChecklists(cardId: string, callerId: string): Promise<CardChecklistsResponseDto> {
      // 1. Verify Card exists and find boardId
      const cardRes = await pool.query(
        `SELECT c.id, l.board_id
         FROM cards c
         JOIN lists l ON l.id = c.list_id
         WHERE c.id = $1`,
        [cardId],
      );
      if (cardRes.rows.length === 0) {
        throw new ChecklistError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
      }
      const boardId = cardRes.rows[0].board_id;

      // 2. Check caller membership in board_members
      const callerRes = await pool.query(
        'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
        [boardId, callerId],
      );
      if (callerRes.rows.length === 0) {
        throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
      }

      // 3. Query all checklists for card
      const checklistsRes = await pool.query(
        `SELECT id, card_id AS "cardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"
         FROM checklists
         WHERE card_id = $1
         ORDER BY position ASC, created_at ASC`,
        [cardId],
      );

      const checklistRows = checklistsRes.rows;
      if (checklistRows.length === 0) {
        return {
          cardId,
          summary: {
            totalChecklists: 0,
            totalItems: 0,
            completedItems: 0,
            progressPercentage: 0,
          },
          checklists: [],
        };
      }

      const checklistIds = checklistRows.map((r: { id: string }) => r.id);

      // 4. Query all items for these checklists
      const itemsRes = await pool.query(
        `SELECT id, checklist_id AS "checklistId", content, is_completed AS "isCompleted", position, created_at AS "createdAt", updated_at AS "updatedAt"
         FROM checklist_items
         WHERE checklist_id = ANY($1::uuid[])
         ORDER BY position ASC, created_at ASC`,
        [checklistIds],
      );

      const itemsByChecklistId = new Map<string, ChecklistItemDto[]>();
      for (const id of checklistIds) {
        itemsByChecklistId.set(id, []);
      }
      for (const row of itemsRes.rows) {
        const itemDto: ChecklistItemDto = {
          id: row.id,
          checklistId: row.checklistId,
          content: row.content,
          isCompleted: Boolean(row.isCompleted),
          position: Number(row.position),
          createdAt: new Date(row.createdAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
        };
        itemsByChecklistId.get(row.checklistId)?.push(itemDto);
      }

      let cardTotalItems = 0;
      let cardCompletedItems = 0;

      const checklists: ChecklistDto[] = checklistRows.map((row: any) => {
        const items = itemsByChecklistId.get(row.id) ?? [];
        const totalItems = items.length;
        const completedItems = items.filter(i => i.isCompleted).length;
        const progressPercentage = calculateProgress(totalItems, completedItems);

        cardTotalItems += totalItems;
        cardCompletedItems += completedItems;

        return {
          id: row.id,
          cardId: row.cardId,
          title: row.title,
          position: Number(row.position),
          totalItems,
          completedItems,
          progressPercentage,
          items,
          createdAt: new Date(row.createdAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
        };
      });

      return {
        cardId,
        summary: {
          totalChecklists: checklists.length,
          totalItems: cardTotalItems,
          completedItems: cardCompletedItems,
          progressPercentage: calculateProgress(cardTotalItems, cardCompletedItems),
        },
        checklists,
      };
    },

    async createChecklist(cardId: string, title: string, callerId: string): Promise<ChecklistDto> {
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
          throw new ChecklistError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        }
        const boardId = cardRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0) {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }
        const role = callerRes.rows[0].role;
        if (role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const posRes = await client.query(
          'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM checklists WHERE card_id = $1',
          [cardId],
        );
        const nextPos = Number(posRes.rows[0].next_pos ?? 0);

        const newId = randomUUID();
        const insertRes = await client.query(
          `INSERT INTO checklists (id, card_id, title, position, created_at, updated_at)
           VALUES ($1, $2, $3, $4, NOW(), NOW())
           RETURNING id, card_id AS "cardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [newId, cardId, title, nextPos],
        );

        await client.query('COMMIT');

        const row = insertRes.rows[0];
        return {
          id: row.id,
          cardId: row.cardId,
          title: row.title,
          position: Number(row.position),
          totalItems: 0,
          completedItems: 0,
          progressPercentage: 0,
          items: [],
          createdAt: new Date(row.createdAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async updateChecklist(checklistId: string, title: string, callerId: string): Promise<ChecklistDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const ckRes = await client.query(
          `SELECT ck.id, ck.card_id, l.board_id
           FROM checklists ck
           JOIN cards c ON c.id = ck.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE ck.id = $1
           FOR UPDATE`,
          [checklistId],
        );
        if (ckRes.rows.length === 0) {
          throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
        }
        const boardId = ckRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const updateRes = await client.query(
          `UPDATE checklists
           SET title = $2, updated_at = NOW()
           WHERE id = $1
           RETURNING id, card_id AS "cardId", title, position, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [checklistId, title],
        );

        const itemsRes = await client.query(
          `SELECT id, checklist_id AS "checklistId", content, is_completed AS "isCompleted", position, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM checklist_items
           WHERE checklist_id = $1
           ORDER BY position ASC, created_at ASC`,
          [checklistId],
        );

        await client.query('COMMIT');

        const row = updateRes.rows[0];
        const items: ChecklistItemDto[] = itemsRes.rows.map((r: any) => ({
          id: r.id,
          checklistId: r.checklistId,
          content: r.content,
          isCompleted: Boolean(r.isCompleted),
          position: Number(r.position),
          createdAt: new Date(r.createdAt).toISOString(),
          updatedAt: new Date(r.updatedAt).toISOString(),
        }));

        const totalItems = items.length;
        const completedItems = items.filter(i => i.isCompleted).length;

        return {
          id: row.id,
          cardId: row.cardId,
          title: row.title,
          position: Number(row.position),
          totalItems,
          completedItems,
          progressPercentage: calculateProgress(totalItems, completedItems),
          items,
          createdAt: new Date(row.createdAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async deleteChecklist(checklistId: string, callerId: string): Promise<void> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const ckRes = await client.query(
          `SELECT ck.id, l.board_id
           FROM checklists ck
           JOIN cards c ON c.id = ck.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE ck.id = $1
           FOR UPDATE`,
          [checklistId],
        );
        if (ckRes.rows.length === 0) {
          throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
        }
        const boardId = ckRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        await client.query('DELETE FROM checklists WHERE id = $1', [checklistId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async createChecklistItem(
      checklistId: string,
      content: string,
      callerId: string,
    ): Promise<ChecklistItemUpdateResponseDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const ckRes = await client.query(
          `SELECT ck.id, l.board_id
           FROM checklists ck
           JOIN cards c ON c.id = ck.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE ck.id = $1
           FOR UPDATE`,
          [checklistId],
        );
        if (ckRes.rows.length === 0) {
          throw new ChecklistError(404, 'CHECKLIST_NOT_FOUND', 'Không tìm thấy danh sách kiểm tra.');
        }
        const boardId = ckRes.rows[0].board_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const posRes = await client.query(
          'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM checklist_items WHERE checklist_id = $1',
          [checklistId],
        );
        const nextPos = Number(posRes.rows[0].next_pos ?? 0);

        const newId = randomUUID();
        const insertRes = await client.query(
          `INSERT INTO checklist_items (id, checklist_id, content, is_completed, position, created_at, updated_at)
           VALUES ($1, $2, $3, false, $4, NOW(), NOW())
           RETURNING id, checklist_id AS "checklistId", content, is_completed AS "isCompleted", position, created_at AS "createdAt", updated_at AS "updatedAt"`,
          [newId, checklistId, content, nextPos],
        );

        const countRes = await client.query(
          `SELECT COUNT(*)::int AS total, COUNT(CASE WHEN is_completed THEN 1 END)::int AS completed
           FROM checklist_items
           WHERE checklist_id = $1`,
          [checklistId],
        );

        await client.query('COMMIT');

        const row = insertRes.rows[0];
        const totalItems = Number(countRes.rows[0].total ?? 0);
        const completedItems = Number(countRes.rows[0].completed ?? 0);

        return {
          item: {
            id: row.id,
            checklistId: row.checklistId,
            content: row.content,
            isCompleted: Boolean(row.isCompleted),
            position: Number(row.position),
            createdAt: new Date(row.createdAt).toISOString(),
            updatedAt: new Date(row.updatedAt).toISOString(),
          },
          checklistSummary: {
            totalItems,
            completedItems,
            progressPercentage: calculateProgress(totalItems, completedItems),
          },
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async updateChecklistItem(
      itemId: string,
      data: { isCompleted?: boolean; content?: string },
      callerId: string,
    ): Promise<ChecklistItemUpdateResponseDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const itemRes = await client.query(
          `SELECT ci.id, ci.checklist_id, l.board_id
           FROM checklist_items ci
           JOIN checklists ck ON ck.id = ci.checklist_id
           JOIN cards c ON c.id = ck.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE ci.id = $1
           FOR UPDATE`,
          [itemId],
        );
        if (itemRes.rows.length === 0) {
          throw new ChecklistError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Không tìm thấy mục kiểm tra.');
        }
        const boardId = itemRes.rows[0].board_id;
        const checklistId = itemRes.rows[0].checklist_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        const sets: string[] = ['updated_at = NOW()'];
        const params: unknown[] = [itemId];
        if (data.isCompleted !== undefined) {
          params.push(data.isCompleted);
          sets.push(`is_completed = $${params.length}`);
        }
        if (data.content !== undefined) {
          params.push(data.content);
          sets.push(`content = $${params.length}`);
        }

        const updateRes = await client.query(
          `UPDATE checklist_items
           SET ${sets.join(', ')}
           WHERE id = $1
           RETURNING id, checklist_id AS "checklistId", content, is_completed AS "isCompleted", position, created_at AS "createdAt", updated_at AS "updatedAt"`,
          params,
        );

        const countRes = await client.query(
          `SELECT COUNT(*)::int AS total, COUNT(CASE WHEN is_completed THEN 1 END)::int AS completed
           FROM checklist_items
           WHERE checklist_id = $1`,
          [checklistId],
        );

        await client.query('COMMIT');

        const row = updateRes.rows[0];
        const totalItems = Number(countRes.rows[0].total ?? 0);
        const completedItems = Number(countRes.rows[0].completed ?? 0);

        return {
          item: {
            id: row.id,
            checklistId: row.checklistId,
            content: row.content,
            isCompleted: Boolean(row.isCompleted),
            position: Number(row.position),
            createdAt: new Date(row.createdAt).toISOString(),
            updatedAt: new Date(row.updatedAt).toISOString(),
          },
          checklistSummary: {
            totalItems,
            completedItems,
            progressPercentage: calculateProgress(totalItems, completedItems),
          },
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async deleteChecklistItem(itemId: string, callerId: string): Promise<ChecklistSummaryDto> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const itemRes = await client.query(
          `SELECT ci.id, ci.checklist_id, l.board_id
           FROM checklist_items ci
           JOIN checklists ck ON ck.id = ci.checklist_id
           JOIN cards c ON c.id = ck.card_id
           JOIN lists l ON l.id = c.list_id
           WHERE ci.id = $1
           FOR UPDATE`,
          [itemId],
        );
        if (itemRes.rows.length === 0) {
          throw new ChecklistError(404, 'CHECKLIST_ITEM_NOT_FOUND', 'Không tìm thấy mục kiểm tra.');
        }
        const boardId = itemRes.rows[0].board_id;
        const checklistId = itemRes.rows[0].checklist_id;

        const callerRes = await client.query(
          'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
          [boardId, callerId],
        );
        if (callerRes.rows.length === 0 || callerRes.rows[0].role === 'Observer') {
          throw new ChecklistError(403, 'FORBIDDEN', 'Không đủ quyền thực hiện thao tác.');
        }

        await client.query('DELETE FROM checklist_items WHERE id = $1', [itemId]);

        const countRes = await client.query(
          `SELECT COUNT(*)::int AS total, COUNT(CASE WHEN is_completed THEN 1 END)::int AS completed
           FROM checklist_items
           WHERE checklist_id = $1`,
          [checklistId],
        );

        await client.query('COMMIT');

        const totalItems = Number(countRes.rows[0].total ?? 0);
        const completedItems = Number(countRes.rows[0].completed ?? 0);

        return {
          totalItems,
          completedItems,
          progressPercentage: calculateProgress(totalItems, completedItems),
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
