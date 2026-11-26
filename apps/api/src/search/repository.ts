import type { Pool } from 'pg';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { SearchRepository, SearchResult } from './contracts.js';

export async function assertSearchDatabaseReady(db: Pick<Pool, 'query'>): Promise<void> {
  try {
    const { rows } = await db.query<{ normalized: string }>(
      "SELECT public.flowboard_search_normalize('ĐĂNG NHẬP') AS normalized",
    );
    if (rows[0]?.normalized === 'dang nhap') return;
  } catch {
    // Keep connection and database error details out of startup logs.
  }
  throw new Error('PBI-047 database is not ready. Apply migration 0015 and verify runtime privileges.');
}

export function createSearchRepository(pool: Pool): SearchRepository {
  const db = drizzle(pool);
  return {
    async search(userId, input) {
      // Board listing requires BOTH Workspace membership (route/service guard)
      // and Board membership (repository). No implicit owner/admin/public access.
      // One statement keeps count and page in the same PostgreSQL snapshot.
      const result = await db.execute(sql`
        WITH pattern AS (
          SELECT '%' || replace(replace(replace(public.flowboard_search_normalize(${input.q}),
            chr(92), chr(92)||chr(92)), '%', chr(92)||'%'), '_', chr(92)||'_') || '%' AS value
        ), visible_boards AS (
          SELECT b.id, b.name FROM public.boards b
          WHERE b.is_archived = false
            AND (${input.boardId ?? null}::uuid IS NULL OR b.id = ${input.boardId ?? null}::uuid)
            AND EXISTS (SELECT 1 FROM public.board_members bm WHERE bm.board_id=b.id AND bm.user_id=${userId}::uuid)
            AND EXISTS (SELECT 1 FROM public.workspace_members wm WHERE wm.workspace_id=b.workspace_id AND wm.user_id=${userId}::uuid)
        ), hits AS (
          SELECT 'board'::text AS type, b.id, b.name AS label, NULL::text AS snippet,
            b.id AS board_id, b.name AS board_name, NULL::uuid AS list_id, NULL::text AS list_name
          FROM visible_boards b CROSS JOIN pattern p
          WHERE ${input.type} IN ('all', 'board')
            AND public.flowboard_search_normalize(b.name) LIKE p.value ESCAPE chr(92)
          UNION ALL
          SELECT 'card', c.id, c.title, left(c.description, 200), b.id, b.name, l.id, l.title
          FROM public.cards c JOIN public.lists l ON l.id=c.list_id
          JOIN visible_boards b ON b.id=l.board_id CROSS JOIN pattern p
          WHERE ${input.type} IN ('all', 'card') AND c.is_archived=false AND l.is_archived=false
            AND (public.flowboard_search_normalize(c.title) LIKE p.value ESCAPE chr(92)
              OR public.flowboard_search_normalize(c.description) LIKE p.value ESCAPE chr(92))
        ), page AS (
          SELECT * FROM hits
          ORDER BY type COLLATE "C", public.flowboard_search_normalize(label) COLLATE "C", id
          LIMIT ${input.limit} OFFSET ${(input.page - 1) * input.limit}
        )
        SELECT (SELECT count(*) FROM hits)::text AS total,
          COALESCE((SELECT jsonb_agg(
            jsonb_build_object('type', type, 'id', id, 'descriptionSnippet', snippet,
              'boardId', board_id, 'boardName', board_name, 'listId', list_id, 'listName', list_name)
            || CASE WHEN type='board' THEN jsonb_build_object('name', label)
              ELSE jsonb_build_object('title', label) END
            ORDER BY type COLLATE "C", public.flowboard_search_normalize(label) COLLATE "C", id
          ) FROM page), '[]'::jsonb) AS items
      `);
      const row = result.rows[0] as { total: string; items: SearchResult['items'] };
      const total = Number(row.total);
      return { items: row.items, pagination: { page: input.page, limit: input.limit, total,
        totalPages: Math.ceil(total / input.limit) } };
    },
  };
}
