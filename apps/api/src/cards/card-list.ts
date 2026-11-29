import type { Pool } from 'pg';
import { z } from 'zod';
import { createDbBoardReaders } from '../authorization/repository.js';
import { createBoardAuthorization } from '../authorization/service.js';
import type { AttachmentDto } from '../attachments/contracts.js';

const uuid = z.string().uuid();
const pageNumber = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max));

export const cardListParamsSchema = z.object({ boardId: uuid }).strict();
export const cardListQuerySchema = z.object({
  listId: uuid.optional(),
  assigneeId: z.union([uuid, z.literal('unassigned')]).optional(),
  labelId: z.union([uuid, z.literal('unlabeled')]).optional(),
  dueDateFilter: z.enum(['overdue', 'upcoming', 'no_due_date', 'has_due_date']).optional(),
  sortBy: z.enum(['title', 'dueDate']).optional(),
  sortDirection: z.enum(['asc', 'desc']).optional(),
  groupBy: z.enum(['list', 'assignee']).optional(),
  archived: z.enum(['true', 'false']).optional(),
  includeDescription: z.literal('true').optional(),
  start: z.iso.datetime({ offset: true }).optional(),
  end: z.iso.datetime({ offset: true }).optional(),
  limit: pageNumber(1, 100).default(50),
  offset: pageNumber(0, 2_147_483_647).default(0),
}).strict().refine(query => !query.sortDirection || query.sortBy)
  .refine(query => (query.start === undefined) === (query.end === undefined), {
    message: 'start và end phải được truyền cùng nhau.',
    path: ['end'],
  })
  .refine(query => query.start === undefined || query.end === undefined
    || Date.parse(query.start) < Date.parse(query.end), {
    message: 'start phải là thời điểm trước end.',
    path: ['end'],
  });

type CardListQuery = z.infer<typeof cardListQuerySchema>;
type CardListRow = {
  coverAttachment?: AttachmentDto | null;
  coverColor?: string | null;
  description?: string | null;
  id: string;
  listId: string;
  listTitle: string;
  title: string;
  position: string;
  dueDate: Date | null;
  assignees: { userId: string; fullName: string; avatarUrl?: string | null }[];
  labels: { id: string; name: string; color: string }[];
};
type BoardListRow = {
  id: string;
  title: string;
  position: number;
};

export type CardListGroupByListItem = {
  groupKey: string;
  listId: string;
  title: string;
  position: number;
  isEmpty: boolean;
  emptyMessage: string | null;
  cards: CardListRow[];
};

export type CardListGroupByAssigneeItem = {
  groupKey: string;
  assigneeId: string | null;
  title: string;
  isUnassigned: boolean;
  cards: CardListRow[];
};

export function createCardListReader(pool: Pick<Pool, 'query'>) {
  const authorization = createBoardAuthorization(createDbBoardReaders(pool));
  return async (userId: string, boardId: string, query: CardListQuery) => {
    await authorization.assertAllowed({
      actor: { userId },
      action: 'board.read',
      target: { kind: 'board', boardId },
    });

    const params: (string | number)[] = [boardId];
    const filters = ['l.board_id = $1'];
    if (query.archived === 'true') {
      filters.push('(c.is_archived = TRUE OR l.is_archived = TRUE)');
    } else if (query.archived === 'false') {
      filters.push('l.is_archived = FALSE AND c.is_archived = FALSE');
    }
    if (query.listId) {
      filters.push(`l.id = $${params.push(query.listId)}`);
    }
    const assigneeScope = 'ca.card_id = c.id AND ca.board_id = l.board_id';
    const activeMemberScope = `${assigneeScope}
      AND EXISTS (SELECT 1 FROM board_members bm WHERE bm.board_id = l.board_id AND bm.user_id = ca.user_id)`;
    const effectiveAssigneeScope = query.groupBy === 'assignee' ? activeMemberScope : assigneeScope;
    if (query.assigneeId === 'unassigned') {
      filters.push(`NOT EXISTS (SELECT 1 FROM card_assignees ca WHERE ${effectiveAssigneeScope})`);
    } else if (query.assigneeId) {
      filters.push(`EXISTS (SELECT 1 FROM card_assignees ca WHERE ${effectiveAssigneeScope}
        AND ca.user_id = $${params.push(query.assigneeId)})`);
    }
    if (query.start !== undefined && query.end !== undefined) {
      filters.push(`c.due_date >= $${params.push(query.start)}`);
      filters.push(`c.due_date < $${params.push(query.end)}`);
    }

    const labelScope = 'cl.card_id = c.id AND lbl.board_id = l.board_id';
    if (query.labelId === 'unlabeled') {
      filters.push(`NOT EXISTS (SELECT 1 FROM card_labels cl JOIN labels lbl ON lbl.id = cl.label_id WHERE ${labelScope})`);
    } else if (query.labelId) {
      filters.push(`EXISTS (SELECT 1 FROM card_labels cl JOIN labels lbl ON lbl.id = cl.label_id WHERE ${labelScope}
        AND cl.label_id = $${params.push(query.labelId)})`);
    }

    if (query.dueDateFilter === 'no_due_date') {
      filters.push('c.due_date IS NULL');
    } else if (query.dueDateFilter === 'has_due_date') {
      filters.push('c.due_date IS NOT NULL');
    } else if (query.dueDateFilter === 'overdue') {
      filters.push("c.due_date IS NOT NULL AND c.due_date < NOW() AND lower(btrim(l.title)) NOT IN ('done', 'hoàn thành')");
    } else if (query.dueDateFilter === 'upcoming') {
      filters.push('c.due_date IS NOT NULL AND c.due_date >= NOW()');
    }

    const order: string[] = [];
    if (query.groupBy === 'assignee') {
      order.push(
        `CASE WHEN EXISTS (SELECT 1 FROM card_assignees ca WHERE ${activeMemberScope}) THEN 0 ELSE 1 END ASC`,
        `(SELECT lower(u.full_name) FROM card_assignees ca JOIN users u ON u.id = ca.user_id WHERE ${activeMemberScope} ORDER BY ca.assigned_at, u.id LIMIT 1) ASC NULLS LAST`,
      );
    }
    if (query.groupBy === 'list' || !query.sortBy) order.push('l.position', 'l.id');
    const direction = query.sortDirection === 'desc' ? 'DESC' : 'ASC';
    if (query.sortBy === 'title') order.push(`lower(c.title) ${direction}`);
    if (query.sortBy === 'dueDate') order.push(`c.due_date ${direction} NULLS LAST`);
    order.push('c.position COLLATE "C"', 'c.id');

    const limitParam = params.push(query.limit + 1);
    const offsetParam = params.push(query.offset);
    const description = query.includeDescription ? 'c.description, ' : '';
    const { rows } = await pool.query<CardListRow>(
      `SELECT c.id, c.title, ${description}c.position, c.due_date AS "dueDate",
              to_jsonb(c)->>'cover_color' AS "coverColor",
              (SELECT jsonb_build_object('id', a.id, 'cardId', a.card_id, 'filename', a.original_filename,
                'mimeType', a.mime_type, 'sizeBytes', a.size_bytes, 'createdAt', a.created_at,
                'uploadedBy', jsonb_build_object('id', a.uploaded_by, 'name', COALESCE(u.full_name, 'Người dùng đã xóa')),
                'isImage', true, 'isCover', true)
               FROM card_attachments a LEFT JOIN users u ON u.id=a.uploaded_by
               WHERE a.id=c.cover_attachment_id AND a.card_id=c.id AND a.deleted_at IS NULL
                 AND a.mime_type IN ('image/png','image/jpeg')) AS "coverAttachment",
              l.id AS "listId", l.title AS "listTitle",
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('userId', u.id, 'fullName', u.full_name, 'avatarUrl', u.avatar_url)
                                 ORDER BY ca.assigned_at, u.id)
                FROM card_assignees ca JOIN users u ON u.id = ca.user_id
                WHERE ${effectiveAssigneeScope}
              ), '[]'::jsonb) AS assignees,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('id', label.id, 'name', label.name, 'color', label.color)
                                 ORDER BY label.name, label.id)
                FROM card_labels cl JOIN labels label ON label.id = cl.label_id
                WHERE cl.card_id = c.id AND label.board_id = l.board_id
              ), '[]'::jsonb) AS labels
       FROM lists l JOIN cards c ON c.list_id = l.id
       WHERE ${filters.join(' AND ')}
       ORDER BY ${order.join(', ')}
       LIMIT $${limitParam} OFFSET $${offsetParam}`,
      params,
    );

    const cards = rows.slice(0, query.limit);
    const nextOffset = rows.length > query.limit ? query.offset + query.limit : null;

    if (query.groupBy === 'list' && query.start === undefined && query.end === undefined) {
      const listParams: string[] = [boardId];
      const listFilters = ['l.board_id = $1'];
      if (query.archived === 'false') {
        listFilters.push('l.is_archived = FALSE');
      }
      if (query.listId) {
        listFilters.push(`l.id = $${listParams.push(query.listId)}`);
      }
      const listRes = await pool.query<BoardListRow>(
        `SELECT l.id, l.title, l.position
         FROM lists l
         WHERE ${listFilters.join(' AND ')}
         ORDER BY l.position ASC, l.id ASC`,
        listParams,
      );
      const boardLists = listRes.rows;
      const cardsByListId = new Map<string, CardListRow[]>();
      for (const card of cards) {
        const bucket = cardsByListId.get(card.listId);
        if (bucket) {
          bucket.push(card);
        } else {
          cardsByListId.set(card.listId, [card]);
        }
      }

      const groups: CardListGroupByListItem[] = boardLists.map(list => {
        const groupCards = cardsByListId.get(list.id) ?? [];
        return {
          groupKey: list.id,
          listId: list.id,
          title: list.title,
          position: list.position,
          isEmpty: groupCards.length === 0,
          emptyMessage: groupCards.length === 0 ? 'Không có thẻ' : null,
          cards: groupCards,
        };
      });

      return {
        cards,
        nextOffset,
        lists: boardLists,
        groups,
        emptyBoardListsMessage: boardLists.length === 0
          ? 'Board này chưa có danh sách nào để gom nhóm'
          : null,
      };
    }

    if (query.groupBy === 'assignee') {
      const assigneeMap = new Map<string, { fullName: string; cards: CardListRow[] }>();
      const unassignedCards: CardListRow[] = [];

      for (const card of cards) {
        if (!card.assignees || card.assignees.length === 0) {
          unassignedCards.push(card);
          continue;
        }
        for (const assignee of card.assignees) {
          const existing = assigneeMap.get(assignee.userId);
          if (existing) {
            existing.cards.push(card);
          } else {
            assigneeMap.set(assignee.userId, {
              fullName: assignee.fullName,
              cards: [card],
            });
          }
        }
      }

      const groups: CardListGroupByAssigneeItem[] = Array.from(assigneeMap.entries()).map(
        ([assigneeId, entry]) => ({
          groupKey: assigneeId,
          assigneeId,
          title: entry.fullName,
          isUnassigned: false,
          cards: entry.cards,
        }),
      );

      if (unassignedCards.length > 0) {
        groups.push({
          groupKey: 'unassigned',
          assigneeId: null,
          title: 'Không có người được gán',
          isUnassigned: true,
          cards: unassignedCards,
        });
      }

      return {
        cards,
        nextOffset,
        groups,
      };
    }

    return {
      cards,
      nextOffset,
    };
  };
}

export function createArchivedItemsReader(pool: Pick<Pool, 'query'>) {
  const authorization = createBoardAuthorization(createDbBoardReaders(pool));
  return async (userId: string, boardId: string) => {
    await authorization.assertAllowed({
      actor: { userId },
      action: 'board.read',
      target: { kind: 'board', boardId },
    });

    const [listsRes, cardsRes] = await Promise.all([
      pool.query(
        `SELECT l.id, l.board_id AS "boardId", l.title, l.position,
                l.is_archived AS "isArchived", l.updated_at AS "updatedAt"
         FROM lists l
         WHERE l.board_id = $1 AND l.is_archived = TRUE
         ORDER BY l.updated_at DESC, l.id`,
        [boardId],
      ),
      pool.query(
        `SELECT c.id, c.list_id AS "listId", l.title AS "listTitle", c.title, c.position,
                c.due_date AS "dueDate", c.is_archived AS "isArchived", c.updated_at AS "updatedAt"
         FROM lists l JOIN cards c ON c.list_id = l.id
         WHERE l.board_id = $1 AND (c.is_archived = TRUE OR l.is_archived = TRUE)
         ORDER BY c.updated_at DESC, c.id`,
        [boardId],
      ),
    ]);

    return {
      lists: listsRes.rows,
      cards: cardsRes.rows,
    };
  };
}
