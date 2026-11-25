import type { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { viewTypes } from '../src/db/schema.js';

export const INITIAL_VIEW_TYPES = [
  { id: 'kanban', code: 'VIEW_KANBAN', name: 'Bảng Kanban', isActive: true },
  { id: 'table', code: 'VIEW_TABLE', name: 'Dạng Bảng', isActive: true },
  { id: 'list', code: 'VIEW_LIST', name: 'Dạng Danh sách', isActive: true },
  { id: 'calendar', code: 'VIEW_CALENDAR', name: 'Dạng Lịch', isActive: true },
] as const;

export async function seedViewTypes(pool: Pool) {
  const db = drizzle(pool);
  for (const item of INITIAL_VIEW_TYPES) {
    await db
      .insert(viewTypes)
      .values(item)
      .onConflictDoUpdate({
        target: viewTypes.id,
        set: {
          code: item.code,
          name: item.name,
          isActive: item.isActive,
        },
      });
  }
}

if (process.argv[1]?.endsWith('seed-view-types.ts')) {
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  try {
    await seedViewTypes(pool);
    console.log('Successfully seeded view types.');
  } finally {
    await pool.end();
  }
}
