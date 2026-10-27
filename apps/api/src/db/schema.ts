import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, integer, timestamp, uniqueIndex, index, check } from 'drizzle-orm/pg-core';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  emailVerifiedAt: time('email_verified_at'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: time('locked_until'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('users_normalized_email_unique').on(sql`lower(btrim(${t.email}))`),
  check('users_name_not_empty', sql`length(btrim(${t.fullName})) > 0`),
  check('users_email_not_empty', sql`length(btrim(${t.email})) > 0`),
  check('users_failed_count_positive', sql`${t.failedLoginCount} >= 0`),
]);

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  familyId: uuid('family_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: time('created_at').notNull(),
  expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'),
  revokedAt: time('revoked_at'),
}, t => [
  index('refresh_user_family_idx').on(t.userId, t.familyId),
  index('refresh_expiry_idx').on(t.expiresAt),
  check('refresh_expiry_after_creation', sql`${t.expiresAt} > ${t.createdAt}`),
]);

// Persist attempts for unknown emails too: identical 401/429 behavior without fake users.
export const loginAttempts = pgTable('login_attempts', {
  identifierHash: text('identifier_hash').primaryKey(),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: time('locked_until'),
  updatedAt: time('updated_at').notNull(),
}, t => [check('attempts_failed_count_positive', sql`${t.failedLoginCount} >= 0`),
  index('login_attempts_cleanup_idx').on(t.updatedAt, t.identifierHash)]);
