import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, timestamp, uniqueIndex, index, check, primaryKey } from 'drizzle-orm/pg-core';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  emailVerifiedAt: time('email_verified_at'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('users_normalized_email_unique').on(sql`lower(btrim(${t.email}))`),
  check('users_name_not_empty', sql`length(btrim(${t.fullName})) > 0`),
  check('users_email_not_empty', sql`length(btrim(${t.email})) > 0`),
]);

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  ownerId: uuid('owner_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_workspaces_owner').on(t.ownerId),
]);

export const workspaceMembers = pgTable('workspace_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  role: text('role').notNull(),
  joinedAt: time('joined_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.workspaceId, t.userId] }),
  index('idx_workspace_members_user').on(t.userId),
  index('idx_workspace_members_workspace').on(t.workspaceId),
  check('workspace_members_role_valid', sql`${t.role} IN ('OWNER', 'ADMIN', 'MEMBER')`),
]);

export type User = typeof users.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;
