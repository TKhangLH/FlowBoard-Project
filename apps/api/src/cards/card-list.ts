import type { Pool } from 'pg';
import { z } from 'zod';
import { createDbBoardReaders } from '../authorization/repository.js';
import { createBoardAuthorization } from '../authorization/service.js';

const uuid = z.string().uuid();
const pageNumber = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max));
const timeZoneSchema = z.string().min(1).max(100).refine(value => {
  // Named IANA zones (including UTC), never numeric offsets or server defaults.
  if (!/^[A-Za-z][A-Za-z0-9_+./-]*$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, { message: 'timeZone phải là tên múi giờ IANA hợp lệ.' });

export const cardListParamsSchema = z.object({ boardId: uuid }).strict();
export const cardListQuerySchema = z.object({
  listId: uuid.optional(),
  assigneeId: z.union([uuid, z.literal('unassigned')]).optional(),
  labelId: z.union([uuid, z.literal('unlabeled')]).optional(),
  dueDateFilter: z.enum(['overdue', 'upcoming', 'no_due_date', 'has_due_date']).optional(),
  sortBy: z.enum(['title', 'dueDate']).optional(),
  sortDirection: z.enum(['asc', 'desc']).optional(),
  groupBy: z.enum(['list', 'dueDate']).optional(),
  timeZone: timeZoneSchema.optional(),
  start: z.iso.datetime({ offset: true }).optional(),
  end: z.iso.datetime({ offset: true }).optional(),
  limit: pageNumber(1, 100).default(50),
  offset: pageNumber(0, 2_147_483_647).default(0),
}).strict().refine(query => !query.sortDirection || query.sortBy)
  .refine(query => query.groupBy !== 'dueDate' || query.timeZone !== undefined, {
    message: 'timeZone là bắt buộc khi groupBy=dueDate.',
    path: ['timeZone'],
  })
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
export type DueDateGroup = 'overdue' | 'today' | 'this_week' | 'later' | 'no_due_date';
type CardListRow = {
  id: string;
  listId: string;
  listTitle: string;
  title: string;
  position: string;
  dueDate: Date | null;
  dueDateGroup?: DueDateGroup;
  assignees: { userId: string; fullName: string }[];
  labels: { id: string; name: string; color: string }[];
};

export function createCardListReader(pool: Pick<Pool, 'query'>, now: () => Date = () => new Date()) {
  const authorization = createBoardAuthorization(createDbBoardReaders(pool));
  return async (userId: string, boardId: string, query: CardListQuery) => {
    await authorization.assertAllowed({
      actor: { userId },
      action: 'board.read',
      target: { kind: 'board', boardId },
    });

    const params: (string | number)[] = [boardId];
    const filters = ['l.board_id = $1'];
    if (query.listId) {
      filters.push(`l.id = $${params.push(query.listId)}`);
    }
    const assigneeScope = 'ca.card_id = c.id AND ca.board_id = l.board_id';
    if (query.assigneeId === 'unassigned') {
      filters.push(`NOT EXISTS (SELECT 1 FROM card_assignees ca WHERE ${assigneeScope})`);
    } else if (query.assigneeId) {
      filters.push(`EXISTS (SELECT 1 FROM card_assignees ca WHERE ${assigneeScope}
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

    let groupCte = '';
    let groupJoin = '';
    let groupSelect = '';
    const order: string[] = [];
    if (query.groupBy === 'dueDate') {
      const zoneParam = params.push(query.timeZone!);
      const nowParam = params.push(now().toISOString());
      // Work in local calendar time: adding a day/week here is DST-safe.
      // PostgreSQL date_trunc('week', ...) starts on Monday.
      groupCte = `WITH due_date_bounds AS (
        SELECT date_trunc('day', $${nowParam}::timestamptz AT TIME ZONE $${zoneParam}::text) AS today,
               date_trunc('week', $${nowParam}::timestamptz AT TIME ZONE $${zoneParam}::text)
                 + INTERVAL '1 week' AS next_week
      ) `;
      groupJoin = `CROSS JOIN due_date_bounds bounds
        CROSS JOIN LATERAL (
          SELECT CASE
            WHEN c.due_date IS NULL THEN 4
            WHEN c.due_date AT TIME ZONE $${zoneParam}::text < bounds.today THEN 0
            WHEN c.due_date AT TIME ZONE $${zoneParam}::text < bounds.today + INTERVAL '1 day' THEN 1
            WHEN c.due_date AT TIME ZONE $${zoneParam}::text < bounds.next_week THEN 2
            ELSE 3
          END AS rank
        ) due_date_group`;
      groupSelect = `, (ARRAY['overdue', 'today', 'this_week', 'later', 'no_due_date'])
                         [due_date_group.rank + 1] AS "dueDateGroup"`;
      order.push('due_date_group.rank');
    }
    if (query.groupBy === 'list' || !query.sortBy) order.push('l.position', 'l.id');
    const direction = query.sortDirection === 'desc' ? 'DESC' : 'ASC';
    if (query.sortBy === 'title') order.push(`lower(c.title) ${direction}`);
    if (query.sortBy === 'dueDate') order.push(`c.due_date ${direction} NULLS LAST`);
    order.push('c.position COLLATE "C"', 'c.id');

    const limitParam = params.push(query.limit + 1);
    const offsetParam = params.push(query.offset);
    const { rows } = await pool.query<CardListRow>(
      `${groupCte}SELECT c.id, c.title, c.position, c.due_date AS "dueDate"${groupSelect},
              l.id AS "listId", l.title AS "listTitle",
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('userId', u.id, 'fullName', u.full_name)
                                 ORDER BY ca.assigned_at, u.id)
                FROM card_assignees ca JOIN users u ON u.id = ca.user_id
                WHERE ${assigneeScope}
              ), '[]'::jsonb) AS assignees,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('id', label.id, 'name', label.name, 'color', label.color)
                                 ORDER BY label.name, label.id)
                FROM card_labels cl JOIN labels label ON label.id = cl.label_id
                WHERE cl.card_id = c.id AND label.board_id = l.board_id
              ), '[]'::jsonb) AS labels
       FROM lists l JOIN cards c ON c.list_id = l.id
       ${groupJoin}
       WHERE ${filters.join(' AND ')}
       ORDER BY ${order.join(', ')}
       LIMIT $${limitParam} OFFSET $${offsetParam}`,
      params,
    );

    return {
      cards: rows.slice(0, query.limit),
      nextOffset: rows.length > query.limit ? query.offset + query.limit : null,
    };
  };
}
