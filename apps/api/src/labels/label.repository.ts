import type pg from 'pg';
import { and, asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Database } from '../db/db.js';
import { cardLabels, cards, labels, lists } from '../db/schema.js';
import type { LabelRecord, LabelRepository } from './label.contracts.js';

export function createLabelRepository(dbOrPool: Database | pg.Pool): LabelRepository {
  const db: Database = 'select' in dbOrPool
    ? (dbOrPool as Database)
    : drizzle(dbOrPool as pg.Pool);

  return {
    async findLabel(labelId: string): Promise<LabelRecord | null> {
      const [row] = await db
        .select()
        .from(labels)
        .where(eq(labels.id, labelId));
      return row ?? null;
    },

    async findLabelsByBoard(boardId: string): Promise<LabelRecord[]> {
      const rows = await db
        .select()
        .from(labels)
        .where(eq(labels.boardId, boardId))
        .orderBy(asc(labels.name));
      return rows;
    },

    async findLabelByName(boardId: string, name: string): Promise<LabelRecord | null> {
      const trimmedLower = name.trim().toLowerCase();
      const [row] = await db
        .select()
        .from(labels)
        .where(
          and(
            eq(labels.boardId, boardId),
            sql`lower(btrim(${labels.name})) = ${trimmedLower}`,
          ),
        );
      return row ?? null;
    },

    async createLabel(data: { boardId: string; name: string; color: string }): Promise<LabelRecord> {
      const [row] = await db
        .insert(labels)
        .values({
          boardId: data.boardId,
          name: data.name.trim(),
          color: data.color.trim(),
        })
        .returning();
      return row;
    },

    async updateLabel(labelId: string, data: { name?: string; color?: string }): Promise<LabelRecord | null> {
      const updates: { name?: string; color?: string; updatedAt: Date } = {
        updatedAt: new Date(),
      };
      if (data.name !== undefined) updates.name = data.name.trim();
      if (data.color !== undefined) updates.color = data.color.trim();

      const [row] = await db
        .update(labels)
        .set(updates)
        .where(eq(labels.id, labelId))
        .returning();
      return row ?? null;
    },

    async deleteLabel(labelId: string): Promise<boolean> {
      const deleted = await db
        .delete(labels)
        .where(eq(labels.id, labelId))
        .returning({ id: labels.id });
      return deleted.length > 0;
    },

    async findCard(cardId: string): Promise<{ id: string; listId: string; boardId: string } | null> {
      const [card] = await db
        .select({
          id: cards.id,
          listId: cards.listId,
          boardId: lists.boardId,
        })
        .from(cards)
        .innerJoin(lists, eq(cards.listId, lists.id))
        .where(eq(cards.id, cardId));
      return card ?? null;
    },

    async getCardLabels(cardId: string): Promise<LabelRecord[]> {
      const rows = await db
        .select({
          id: labels.id,
          boardId: labels.boardId,
          name: labels.name,
          color: labels.color,
          createdAt: labels.createdAt,
          updatedAt: labels.updatedAt,
        })
        .from(cardLabels)
        .innerJoin(labels, eq(cardLabels.labelId, labels.id))
        .where(eq(cardLabels.cardId, cardId))
        .orderBy(asc(labels.name));
      return rows;
    },

    async assignLabelToCard(cardId: string, labelId: string): Promise<boolean> {
      await db
        .insert(cardLabels)
        .values({
          cardId,
          labelId,
        })
        .onConflictDoNothing();
      return true;
    },

    async unassignLabelFromCard(cardId: string, labelId: string): Promise<boolean> {
      const deleted = await db
        .delete(cardLabels)
        .where(and(eq(cardLabels.cardId, cardId), eq(cardLabels.labelId, labelId)))
        .returning({ cardId: cardLabels.cardId });
      return deleted.length > 0;
    },

    async isLabelAssigned(cardId: string, labelId: string): Promise<boolean> {
      const [row] = await db
        .select({ cardId: cardLabels.cardId })
        .from(cardLabels)
        .where(and(eq(cardLabels.cardId, cardId), eq(cardLabels.labelId, labelId)))
        .limit(1);
      return Boolean(row);
    },
  };
}

