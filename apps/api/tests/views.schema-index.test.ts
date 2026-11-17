import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { cardAssignees, cardLabels, cards, labels, lists } from '../src/db/schema.js';

function getIndexColumnsMap(table: Parameters<typeof getTableConfig>[0]): Map<string, { unique: boolean; columns: string[] }> {
  const config = getTableConfig(table);
  const result = new Map<string, { unique: boolean; columns: string[] }>();

  for (const idx of config.indexes) {
    const name = idx.config.name ?? '';
    const columns = idx.config.columns.map(col => ('name' in col && typeof col.name === 'string' ? col.name : 'expression'));
    result.set(name, {
      unique: Boolean(idx.config.unique),
      columns,
    });
  }

  return result;
}

describe('[PBI-020] Chuẩn hóa Schema & Index DB cho truy vấn Lọc / Sắp xếp / Nhóm (Table/List/Calendar Views)', () => {
  it('chuẩn hóa bảng lists với cột is_archived và các index sắp xếp/lọc theo Board', () => {
    const config = getTableConfig(lists);
    const columnMap = new Map(config.columns.map(col => [col.name, col]));

    expect(columnMap.has('id')).toBe(true);
    expect(columnMap.has('board_id')).toBe(true);
    expect(columnMap.has('title')).toBe(true);
    expect(columnMap.has('position')).toBe(true);

    const isArchivedCol = columnMap.get('is_archived');
    expect(isArchivedCol).toBeDefined();
    expect(isArchivedCol?.getSQLType()).toBe('boolean');
    expect(isArchivedCol?.notNull).toBe(true);
    expect(isArchivedCol?.default).toBe(false);

    const indexes = getIndexColumnsMap(lists);
    expect(indexes.get('idx_lists_board')).toEqual({
      unique: false,
      columns: ['board_id'],
    });
    expect(indexes.get('idx_lists_board_position')).toEqual({
      unique: false,
      columns: ['board_id', 'position'],
    });
    expect(indexes.get('idx_lists_board_archived')).toEqual({
      unique: false,
      columns: ['board_id', 'is_archived'],
    });
  });

  it('chuẩn hóa bảng cards với cột description, is_archived, due_date, position', () => {
    const config = getTableConfig(cards);
    const columnMap = new Map(config.columns.map(col => [col.name, col]));

    const descriptionCol = columnMap.get('description');
    expect(descriptionCol).toBeDefined();
    expect(descriptionCol?.getSQLType()).toBe('text');
    expect(descriptionCol?.notNull).toBe(false);

    const dueDateCol = columnMap.get('due_date');
    expect(dueDateCol).toBeDefined();
    expect(dueDateCol?.notNull).toBe(false);

    const isArchivedCol = columnMap.get('is_archived');
    expect(isArchivedCol).toBeDefined();
    expect(isArchivedCol?.getSQLType()).toBe('boolean');
    expect(isArchivedCol?.notNull).toBe(true);
    expect(isArchivedCol?.default).toBe(false);
  });

  it('đánh đầy đủ các index trên bảng cards phục vụ Sort (due_date, title, created_at), Filter và Group', () => {
    const indexes = getIndexColumnsMap(cards);

    // Unique index cho Fractional Indexing (duy trì thứ tự trong Kanban & List View)
    expect(indexes.get('cards_list_id_position_unique')).toEqual({
      unique: true,
      columns: ['list_id', 'position'],
    });

    // Index lọc theo cột (List)
    expect(indexes.get('idx_cards_list_id')).toEqual({
      unique: false,
      columns: ['list_id'],
    });

    // Index phục vụ Calendar View và Gom nhóm theo Hạn chót (Quá hạn, Hôm nay, Tuần này, Tương lai)
    expect(indexes.get('idx_cards_due_date')).toEqual({
      unique: false,
      columns: ['due_date'],
    });

    // Composite index phục vụ lọc theo List kết hợp sắp xếp/lọc theo Hạn chót
    expect(indexes.get('idx_cards_list_due_date')).toEqual({
      unique: false,
      columns: ['list_id', 'due_date'],
    });

    // Composite index phục vụ sắp xếp theo Tiêu đề thẻ trong Table View
    expect(indexes.get('idx_cards_list_title')).toEqual({
      unique: false,
      columns: ['list_id', 'title'],
    });

    // Composite index phục vụ tiêu chí sắp xếp phụ mặc định (created_at) khi các giá trị cột bằng nhau
    expect(indexes.get('idx_cards_list_created_at')).toEqual({
      unique: false,
      columns: ['list_id', 'created_at'],
    });

    // Composite index lọc loại trừ thẻ đã lưu trữ (archived) khỏi các View
    expect(indexes.get('idx_cards_list_archived')).toEqual({
      unique: false,
      columns: ['list_id', 'is_archived'],
    });
  });

  it('đánh đầy đủ index trên bảng card_assignees và card_labels phục vụ lọc/gom nhóm theo Thành viên và Nhãn', () => {
    const assigneeIndexes = getIndexColumnsMap(cardAssignees);

    expect(assigneeIndexes.get('idx_card_assignees_card')).toEqual({
      unique: false,
      columns: ['card_id'],
    });
    expect(assigneeIndexes.get('idx_card_assignees_user_id')).toEqual({
      unique: false,
      columns: ['user_id'],
    });
    expect(assigneeIndexes.get('idx_card_assignees_board_user')).toEqual({
      unique: false,
      columns: ['board_id', 'user_id'],
    });
    expect(assigneeIndexes.get('idx_card_assignees_board_user_card')).toEqual({
      unique: false,
      columns: ['board_id', 'user_id', 'card_id'],
    });

    const labelIndexes = getIndexColumnsMap(cardLabels);
    expect(labelIndexes.get('idx_card_labels_card_id')).toEqual({
      unique: false,
      columns: ['card_id'],
    });
    expect(labelIndexes.get('idx_card_labels_label_id')).toEqual({
      unique: false,
      columns: ['label_id'],
    });

    const boardLabelIndexes = getIndexColumnsMap(labels);
    expect(boardLabelIndexes.get('idx_labels_board_id')).toEqual({
      unique: false,
      columns: ['board_id'],
    });
  });

  it('đồng bộ file migration SQL 0006 với các cột và index đã chuẩn hóa trong schema.ts', async () => {
    const sqlPath = resolve(import.meta.dirname, '../drizzle/0006_views_schema_and_indexes.sql');
    const sqlContent = await readFile(sqlPath, 'utf8');

    expect(sqlContent).toContain('ALTER TABLE "lists" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;');
    expect(sqlContent).toContain('ALTER TABLE "cards" ADD COLUMN "description" text;');
    expect(sqlContent).toContain('ALTER TABLE "cards" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;');

    const expectedIndexes = [
      'idx_lists_board_position',
      'idx_lists_board_archived',
      'idx_cards_due_date',
      'idx_cards_list_due_date',
      'idx_cards_list_title',
      'idx_cards_list_created_at',
      'idx_cards_list_archived',
      'idx_card_assignees_user_id',
      'idx_card_assignees_board_user_card',
    ];

    for (const indexName of expectedIndexes) {
      expect(sqlContent).toContain(`CREATE INDEX "${indexName}"`);
    }
  });
});

