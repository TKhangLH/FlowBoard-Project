import { relations, sql } from 'drizzle-orm';
import { pgTable, uuid, text, varchar, integer, timestamp, uniqueIndex, unique, index, check, primaryKey, boolean, foreignKey, jsonb, type AnyPgColumn } from 'drizzle-orm/pg-core';

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
// PBI-041: durable outbox; sensitive template data is encrypted, then erased on completion.
export const emailJobs = pgTable('email_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobType: text('job_type').notNull(),
  recipient: text('recipient').notNull(),
  payloadCiphertext: text('payload_ciphertext'),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull(),
  nextAttemptAt: time('next_attempt_at').notNull().defaultNow(),
  expiresAt: time('expires_at').notNull(),
  lockedUntil: time('locked_until'),
  lockedBy: uuid('locked_by'),
  idempotencyKey: text('idempotency_key').notNull(),
  lastErrorCode: text('last_error_code'),
  createdAt: time('created_at').notNull().defaultNow(),
  sentAt: time('sent_at'),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('email_jobs_idempotency_unique').on(t.idempotencyKey),
  index('email_jobs_pending_idx').on(t.nextAttemptAt, t.createdAt, t.id).where(sql`${t.status} = 'pending'`),
  index('email_jobs_lease_idx').on(t.lockedUntil, t.id).where(sql`${t.status} = 'processing'`),
  index('email_jobs_expiry_idx').on(t.expiresAt, t.id).where(sql`${t.status} IN ('pending', 'processing')`),
  index('email_jobs_cleanup_idx').on(t.updatedAt, t.id).where(sql`${t.status} IN ('sent', 'failed')`),
  check('email_jobs_type_valid', sql`${t.jobType} IN ('reset_password', 'invitation', 'verify_email', 'card_assigned', 'card_comment', 'comment_mention', 'card_due_soon')`),
  check('email_jobs_status_valid', sql`${t.status} IN ('pending', 'processing', 'sent', 'failed')`),
  check('email_jobs_attempts_valid', sql`${t.attempts} >= 0 AND ${t.maxAttempts} BETWEEN 1 AND 20 AND ${t.attempts} <= ${t.maxAttempts}`),
  check('email_jobs_lease_valid', sql`(${t.status} = 'processing' AND ${t.lockedUntil} IS NOT NULL AND ${t.lockedBy} IS NOT NULL) OR (${t.status} <> 'processing' AND ${t.lockedUntil} IS NULL AND ${t.lockedBy} IS NULL)`),
  check('email_jobs_payload_valid', sql`(${t.status} IN ('pending', 'processing') AND ${t.payloadCiphertext} IS NOT NULL) OR (${t.status} IN ('sent', 'failed') AND ${t.payloadCiphertext} IS NULL)`),
  check('email_jobs_expiry_valid', sql`${t.expiresAt} > ${t.createdAt}`),
]);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
  authVersion: integer('auth_version').notNull().default(0),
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
  check('users_auth_version_nonnegative', sql`${t.authVersion} >= 0`),
]);

export const googleIdentities = pgTable('google_identities', {
  subject: text('subject').primaryKey(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  email: text('email'),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdAt: time('created_at').notNull(), expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'), revokedAt: time('revoked_at'),
}, t => [
  uniqueIndex('password_reset_hash_unique').on(t.tokenHash),
  uniqueIndex('password_reset_one_active').on(t.userId).where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  index('password_reset_expiry_idx').on(t.expiresAt, t.id),
  check('password_reset_expiry_valid', sql`${t.expiresAt} > ${t.createdAt}`),
]);
export const passwordResetLimits = pgTable('password_reset_limits', {
  identifierHash: text('identifier_hash').primaryKey(), windowStartedAt: time('window_started_at').notNull(),
  requestCount: integer('request_count').notNull(),
}, t => [
  check('password_reset_count_valid', sql`${t.requestCount} BETWEEN 1 AND 4`),
  index('password_reset_limits_window_idx').on(t.windowStartedAt, t.identifierHash),
]);

// PBI-044: email verification tokens (10m expiry, single-use) & resend rate limits.
export const emailVerificationTokens = pgTable('email_verification_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdAt: time('created_at').notNull(),
  expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'),
  revokedAt: time('revoked_at'),
}, t => [
  uniqueIndex('email_verification_hash_unique').on(t.tokenHash),
  uniqueIndex('email_verification_one_active').on(t.userId).where(sql`${t.usedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  index('email_verification_expiry_idx').on(t.expiresAt, t.id),
  check('email_verification_expiry_valid', sql`${t.expiresAt} > ${t.createdAt}`),
]);

export const emailVerificationLimits = pgTable('email_verification_limits', {
  identifierHash: text('identifier_hash').primaryKey(),
  windowStartedAt: time('window_started_at').notNull(),
  requestCount: integer('request_count').notNull(),
}, t => [
  check('email_verification_count_valid', sql`${t.requestCount} BETWEEN 1 AND 4`),
  index('email_verification_limits_window_idx').on(t.windowStartedAt, t.identifierHash),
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

export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  description: text('description'),
  ownerId: uuid('owner_id')
    .references(() => users.id, { onDelete: 'restrict' })
    .notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('workspaces_slug_unique').on(t.slug),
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
  uniqueIndex('workspace_members_workspace_id_user_id_pk').on(t.workspaceId, t.userId),
  index('idx_workspace_members_user').on(t.userId),
  index('idx_workspace_members_workspace').on(t.workspaceId),
  check('workspace_members_role_valid', sql`${t.role} IN ('OWNER', 'ADMIN', 'MEMBER')`),
]);

export type User = typeof users.$inferSelect;
export type Workspace = typeof workspaces.$inferSelect;
export type WorkspaceMember = typeof workspaceMembers.$inferSelect;

// --- PBI-008: Bảng Board và BoardMember (nối thêm, không sửa bảng cũ) ---
export const boards = pgTable('boards', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description'),
  isArchived: boolean('is_archived').notNull().default(false),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_boards_workspace').on(t.workspaceId),
  index('idx_boards_workspace_archived').on(t.workspaceId, t.isArchived),
]);

export const boardMembers = pgTable('board_members', {
  boardId: uuid('board_id')
    .references(() => boards.id, { onDelete: 'cascade' })
    .notNull(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.boardId, t.userId] }),
  index('idx_board_members_board').on(t.boardId),
  index('idx_board_members_user').on(t.userId),
  check('board_members_role_valid', sql`${t.role} IN ('Admin', 'Member', 'Observer')`),
]);

export type Board = typeof boards.$inferSelect;
export type BoardMember = typeof boardMembers.$inferSelect;

// --- PBI-032: Quản lý danh mục loại View và Cấu hình View người dùng theo Board ---
// NOTE: table_view_preferences đã được drop (0017_drop_table_view_preferences.sql).
//       hidden_columns nay lưu trong user_board_view_configs.settings cho view_type_id='table'.
export const viewTypes = pgTable('view_types', {
  id: varchar('id', { length: 50 }).primaryKey(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: text('name').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const userBoardViewConfigs = pgTable('user_board_view_configs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  boardId: uuid('board_id')
    .references(() => boards.id, { onDelete: 'cascade' })
    .notNull(),
  viewTypeId: varchar('view_type_id', { length: 50 })
    .references(() => viewTypes.id, { onDelete: 'restrict' })
    .notNull(),
  settings: jsonb('settings').notNull().default({}),
  isLastActive: boolean('is_last_active').default(false).notNull(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  unique('uq_user_board_view').on(t.userId, t.boardId, t.viewTypeId),
  index('idx_user_board_view_configs_user_board').on(t.userId, t.boardId),
]);

export type ViewType = typeof viewTypes.$inferSelect;
export type UserBoardViewConfig = typeof userBoardViewConfigs.$inferSelect;
export type InsertUserBoardViewConfig = typeof userBoardViewConfigs.$inferInsert;


// --- PBI-010 & PBI-011 & PBI-020: Bảng List và Card (chuẩn hóa schema & index cho đa View: lọc/sắp xếp/nhóm) ---
export const lists = pgTable('lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  boardId: uuid('board_id')
    .references(() => boards.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  position: integer('position').notNull().default(0),
  isArchived: boolean('is_archived').notNull().default(false),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_lists_board').on(t.boardId),
  index('idx_lists_board_position').on(t.boardId, t.position),
  index('idx_lists_board_archived').on(t.boardId, t.isArchived),
]);

export type List = typeof lists.$inferSelect;

export const cards = pgTable('cards', {
  id: uuid('id').defaultRandom().primaryKey(),
  coverAttachmentId: uuid('cover_attachment_id').references((): AnyPgColumn => cardAttachments.id, { onDelete: 'set null' }),
  coverColor: text('cover_color'),
  listId: uuid('list_id')
    .references(() => lists.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description'),
  position: text('position').notNull(),
  dueDate: time('due_date'),
  isArchived: boolean('is_archived').notNull().default(false),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('cards_list_id_position_unique').on(t.listId, t.position),
  index('idx_cards_list_id').on(t.listId),
  index('idx_cards_due_date').on(t.dueDate),
  index('idx_cards_list_due_date').on(t.listId, t.dueDate),
  index('idx_cards_list_title').on(t.listId, t.title),
  index('idx_cards_list_created_at').on(t.listId, t.createdAt),
  index('idx_cards_list_archived').on(t.listId, t.isArchived),
  check('cards_cover_color_valid', sql`${t.coverColor} IS NULL OR (${t.coverColor} ~ '^#[0-9a-f]{6}$' AND ${t.coverAttachmentId} IS NULL)`),
]);

export type Card = typeof cards.$inferSelect;

export const attachmentObjects = pgTable('attachment_objects', {
  storageKey: text('storage_key').primaryKey(),
  deleteAfter: time('delete_after'),
  storageDeletedAt: time('storage_deleted_at'),
  createdAt: time('created_at').notNull().defaultNow(),
}, t => [index('attachment_objects_cleanup_idx').on(t.deleteAfter, t.storageKey)
  .where(sql`${t.deleteAfter} IS NOT NULL AND ${t.storageDeletedAt} IS NULL`)]).enableRLS();

export const cardAttachments = pgTable('card_attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  cardId: uuid('card_id').notNull().references(() => cards.id, { onDelete: 'cascade' }),
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storageKey: text('storage_key').notNull().references(() => attachmentObjects.storageKey),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: time('created_at').notNull().defaultNow(),
  deletedAt: time('deleted_at'),
  storageDeletedAt: time('storage_deleted_at'),
}, t => [uniqueIndex('card_attachments_storage_key_unique').on(t.storageKey),
  index('card_attachments_card_created_idx').on(t.cardId, t.createdAt, t.id),
  index('card_attachments_cleanup_idx').on(t.deletedAt, t.id).where(sql`${t.deletedAt} IS NOT NULL AND ${t.storageDeletedAt} IS NULL`),
  check('card_attachments_mime_type_check', sql`${t.mimeType} IN ('application/pdf', 'image/png', 'image/jpeg')`),
  check('card_attachments_size_bytes_check', sql`${t.sizeBytes} BETWEEN 1 AND 10485760`)]).enableRLS();

// --- PBI-016: Bảng CardAssignees (gán thành viên vào thẻ) ---
export const cardAssignees = pgTable('card_assignees', {
  cardId: uuid('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  boardId: uuid('board_id')
    .references(() => boards.id, { onDelete: 'cascade' })
    .notNull(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  assignedAt: time('assigned_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.cardId, t.userId] }),
  foreignKey({
    columns: [t.boardId, t.userId],
    foreignColumns: [boardMembers.boardId, boardMembers.userId],
  }).onDelete('cascade'),
  index('idx_card_assignees_card').on(t.cardId),
  index('idx_card_assignees_user_id').on(t.userId),
  index('idx_card_assignees_board_user').on(t.boardId, t.userId),
  index('idx_card_assignees_board_user_card').on(t.boardId, t.userId, t.cardId),
]);

export type CardAssignee = typeof cardAssignees.$inferSelect;

// --- PBI-014: Quản lý Nhãn (Labels) cho thẻ ---
export const labels = pgTable('labels', {
  id: uuid('id').defaultRandom().primaryKey(),
  boardId: uuid('board_id')
    .references(() => boards.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_labels_board_id').on(t.boardId),
  uniqueIndex('unique_board_label_name').on(t.boardId, sql`lower(btrim(${t.name}))`),
  check('labels_name_not_empty', sql`length(btrim(${t.name})) > 0`),
]);

export type Label = typeof labels.$inferSelect;

export const cardLabels = pgTable('card_labels', {
  cardId: uuid('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  labelId: uuid('label_id')
    .references(() => labels.id, { onDelete: 'cascade' })
    .notNull(),
  assignedAt: time('assigned_at').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.cardId, t.labelId] }),
  index('idx_card_labels_card_id').on(t.cardId),
  index('idx_card_labels_label_id').on(t.labelId),
]);

export type CardLabel = typeof cardLabels.$inferSelect;

export const checklists = pgTable('checklists', {
  id: uuid('id').defaultRandom().primaryKey(),
  cardId: uuid('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  position: integer('position').notNull().default(0),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_checklists_card_id').on(t.cardId),
]);

export type Checklist = typeof checklists.$inferSelect;

export const checklistItems = pgTable('checklist_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  checklistId: uuid('checklist_id')
    .references(() => checklists.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  isCompleted: boolean('is_completed').notNull().default(false),
  position: integer('position').notNull().default(0),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_checklist_items_checklist_id').on(t.checklistId),
]);

export type ChecklistItem = typeof checklistItems.$inferSelect;

export const activityLogs = pgTable('activity_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  cardId: uuid('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  actorUserId: uuid('actor_user_id')
    .references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  description: text('description').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}, t => [
  index('idx_activity_logs_card_created_at').on(t.cardId, t.createdAt),
  index('idx_activity_logs_actor_user_id').on(t.actorUserId),
]);

export type ActivityLog = typeof activityLogs.$inferSelect;

export const usersRelations = relations(users, ({ many }) => ({
  refreshTokens: many(refreshTokens),
  ownedWorkspaces: many(workspaces),
  workspaceMemberships: many(workspaceMembers),
  boardMemberships: many(boardMembers),
  cardAssignments: many(cardAssignees),
  activityLogs: many(activityLogs),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
}));

export const workspacesRelations = relations(workspaces, ({ one, many }) => ({
  owner: one(users, { fields: [workspaces.ownerId], references: [users.id] }),
  members: many(workspaceMembers),
  boards: many(boards),
}));

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, { fields: [workspaceMembers.workspaceId], references: [workspaces.id] }),
  user: one(users, { fields: [workspaceMembers.userId], references: [users.id] }),
}));

export const boardsRelations = relations(boards, ({ one, many }) => ({
  workspace: one(workspaces, { fields: [boards.workspaceId], references: [workspaces.id] }),
  members: many(boardMembers),
  lists: many(lists),
  labels: many(labels),
}));

export const boardMembersRelations = relations(boardMembers, ({ one }) => ({
  board: one(boards, { fields: [boardMembers.boardId], references: [boards.id] }),
  user: one(users, { fields: [boardMembers.userId], references: [users.id] }),
}));

export const listsRelations = relations(lists, ({ one, many }) => ({
  board: one(boards, { fields: [lists.boardId], references: [boards.id] }),
  cards: many(cards),
}));

export const cardsRelations = relations(cards, ({ one, many }) => ({
  list: one(lists, { fields: [cards.listId], references: [lists.id] }),
  labels: many(cardLabels),
  assignees: many(cardAssignees),
  checklists: many(checklists),
  activityLogs: many(activityLogs),
}));

export const cardAssigneesRelations = relations(cardAssignees, ({ one }) => ({
  card: one(cards, { fields: [cardAssignees.cardId], references: [cards.id] }),
  user: one(users, { fields: [cardAssignees.userId], references: [users.id] }),
  board: one(boards, { fields: [cardAssignees.boardId], references: [boards.id] }),
}));

export const labelsRelations = relations(labels, ({ one, many }) => ({
  board: one(boards, { fields: [labels.boardId], references: [boards.id] }),
  cards: many(cardLabels),
}));

export const cardLabelsRelations = relations(cardLabels, ({ one }) => ({
  card: one(cards, { fields: [cardLabels.cardId], references: [cards.id] }),
  label: one(labels, { fields: [cardLabels.labelId], references: [labels.id] }),
}));

export const checklistsRelations = relations(checklists, ({ one, many }) => ({
  card: one(cards, { fields: [checklists.cardId], references: [cards.id] }),
  items: many(checklistItems),
}));

export const checklistItemsRelations = relations(checklistItems, ({ one }) => ({
  checklist: one(checklists, { fields: [checklistItems.checklistId], references: [checklists.id] }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  card: one(cards, { fields: [activityLogs.cardId], references: [cards.id] }),
  actor: one(users, { fields: [activityLogs.actorUserId], references: [users.id] }),
}));


// --- PBI-018: Quản lý Bình luận (Comments) trong thẻ ---
export const cardComments = pgTable('card_comments', {
  id: uuid('id').defaultRandom().primaryKey(),
  cardId: uuid('card_id')
    .references(() => cards.id, { onDelete: 'cascade' })
    .notNull(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_card_comments_card_id').on(t.cardId),
  index('idx_card_comments_user_id').on(t.userId),
  index('idx_card_comments_card_created_at').on(t.cardId, t.createdAt),
]);

export type CardComment = typeof cardComments.$inferSelect;

export const commentMentions = pgTable('comment_mentions', {
  commentId: uuid('comment_id').notNull().references(() => cardComments.id, { onDelete: 'cascade' }),
  targetKey: text('target_key').notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  displayName: text('display_name').notNull(),
  occurrences: jsonb('occurrences').$type<{ start: number; end: number }[]>().notNull(),
}, t => [
  primaryKey({ name: 'comment_mentions_pkey', columns: [t.commentId, t.targetKey] }),
  index('comment_mentions_user_idx').on(t.userId),
  check('comment_mentions_occurrences_valid', sql`jsonb_typeof(${t.occurrences}) = 'array' AND jsonb_array_length(${t.occurrences}) > 0`),
]);

export const cardCommentsRelations = relations(cardComments, ({ one }) => ({
  card: one(cards, { fields: [cardComments.cardId], references: [cards.id] }),
  user: one(users, { fields: [cardComments.userId], references: [users.id] }),
}));

// PBI-045: token hashes only; PBI-041 stores encrypted delivery payloads.
export const invitations = pgTable('invitations', {
  id: uuid('id').defaultRandom().primaryKey(),
  kind: text('kind').notNull(),
  boardId: uuid('board_id').references(() => boards.id, { onDelete: 'cascade' }),
  workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
  inviteeEmailNormalized: text('invitee_email_normalized'),
  invitedRole: text('invited_role').notNull(),
  tokenHash: text('token_hash').notNull(),
  status: text('status').notNull().default('pending'),
  expiresAt: time('expires_at').notNull(),
  createdBy: uuid('created_by').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
  acceptedAt: time('accepted_at'), revokedAt: time('revoked_at'),
}, t => [
  uniqueIndex('invitations_token_hash_unique').on(t.tokenHash),
  uniqueIndex('invitations_board_pending_email_unique').on(t.boardId, t.inviteeEmailNormalized).where(sql`${t.status} = 'pending' AND ${t.kind} = 'email'`),
  uniqueIndex('invitations_workspace_pending_email_unique').on(t.workspaceId, t.inviteeEmailNormalized).where(sql`${t.status} = 'pending' AND ${t.kind} = 'email'`),
  index('invitations_board_pending_idx').on(t.boardId, t.status, t.createdAt),
  index('invitations_workspace_pending_idx').on(t.workspaceId, t.status, t.createdAt),
  check('invitations_scope_valid', sql`(${t.boardId} IS NOT NULL) <> (${t.workspaceId} IS NOT NULL)`),
  check('invitations_kind_valid', sql`(${t.kind} = 'email' AND ${t.inviteeEmailNormalized} IS NOT NULL AND length(${t.inviteeEmailNormalized}) BETWEEN 3 AND 254 AND ${t.inviteeEmailNormalized} = lower(btrim(${t.inviteeEmailNormalized}))) OR (${t.kind} = 'link' AND ${t.inviteeEmailNormalized} IS NULL)`),
  check('invitations_role_valid', sql`(${t.boardId} IS NOT NULL AND ${t.invitedRole} IN ('Member','Observer')) OR (${t.workspaceId} IS NOT NULL AND ${t.invitedRole} = 'MEMBER')`),
  check('invitations_token_hash_valid', sql`${t.tokenHash} ~ '^[a-f0-9]{64}$'`),
  check('invitations_expiry_valid', sql`${t.expiresAt} > ${t.createdAt}`),
  check('invitations_state_valid', sql`(${t.status} = 'pending' AND ${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NULL) OR (${t.status} = 'accepted' AND ${t.kind} = 'email' AND ${t.acceptedAt} IS NOT NULL AND ${t.revokedAt} IS NULL) OR (${t.status} = 'revoked' AND ${t.revokedAt} IS NOT NULL AND ${t.acceptedAt} IS NULL)`),
]);

export const invitationAcceptances = pgTable('invitation_acceptances', {
  id: uuid('id').defaultRandom().primaryKey(),
  invitationId: uuid('invitation_id').notNull().references(() => invitations.id, { onDelete: 'cascade' }),
  acceptedByUserId: uuid('accepted_by_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  acceptedAt: time('accepted_at').notNull().defaultNow(),
}, t => [uniqueIndex('invitation_acceptances_user_unique').on(t.invitationId, t.acceptedByUserId)]);

// PBI-050: per-user email notification preferences (all enabled by default).
export const emailNotificationPreferences = pgTable('email_notification_preferences', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  cardAssigned: boolean('card_assigned').notNull().default(true),
  cardComment: boolean('card_comment').notNull().default(true),
  commentMention: boolean('comment_mention').notNull().default(true),
  dueSoon: boolean('due_soon').notNull().default(true),
  updatedAt: time('updated_at').notNull().defaultNow(),
});

export type EmailNotificationPreference = typeof emailNotificationPreferences.$inferSelect;

// PBI-048: in-app realtime notification center.
export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  boardId: uuid('board_id').references(() => boards.id, { onDelete: 'set null' }),
  cardId: uuid('card_id').references(() => cards.id, { onDelete: 'set null' }),
  commentId: uuid('comment_id').references(() => cardComments.id, { onDelete: 'set null' }),
  isRead: boolean('is_read').notNull().default(false),
  readAt: time('read_at'),
  dedupeKey: text('dedupe_key'),
  groupCount: integer('group_count').notNull().default(1),
  groupActors: jsonb('group_actors').$type<Array<{ id: string; name: string }>>().notNull().default([]),
  invalidationReason: text('invalidation_reason'),
  revision: integer('revision').notNull().default(0),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_notifications_user_created').on(t.userId, t.createdAt, t.id),
  index('idx_notifications_user_updated').on(t.userId, t.updatedAt, t.id),
  index('idx_notifications_user_unread').on(t.userId).where(sql`${t.isRead} = false`),
  index('idx_notifications_comment_coalesce').on(t.userId, t.cardId, t.createdAt).where(sql`${t.type} = 'card_comment' AND ${t.isRead} = false`),
  uniqueIndex('notifications_dedupe_key_unique').on(t.dedupeKey).where(sql`${t.dedupeKey} IS NOT NULL`),
  check('notifications_type_valid', sql`${t.type} IN ('card_assigned', 'card_comment', 'comment_mention', 'invitation', 'due_soon')`),
]);

export type NotificationRecord = typeof notifications.$inferSelect;

// Firebase Cloud Messaging browser installations, keyed by Firebase Installation ID.
export const firebasePushInstallations = pgTable('firebase_push_installations', {
  fid: text('fid').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
}, t => [
  index('idx_firebase_push_installations_user').on(t.userId),
  check('firebase_push_installations_fid_length', sql`char_length(${t.fid}) BETWEEN 20 AND 128`),
]);

export type FirebasePushInstallation = typeof firebasePushInstallations.$inferSelect;

export const notificationCoalescedEvents = pgTable('notification_coalesced_events', {
  dedupeKey: text('dedupe_key').primaryKey(),
  notificationId: uuid('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  commentId: uuid('comment_id').references(() => cardComments.id, { onDelete: 'set null' }),
}, t => [
  index('idx_notification_coalesced_events_notification').on(t.notificationId),
  index('idx_notification_coalesced_events_comment').on(t.commentId).where(sql`${t.commentId} IS NOT NULL`),
]).enableRLS();

// Durable retry queue for deleting superseded/removed user avatars from external storage.
export const avatarCleanupJobs = pgTable('avatar_cleanup_jobs', {
  avatarUrl: text('avatar_url').primaryKey(),
  deleteAfter: time('delete_after').notNull().defaultNow(),
  deletedAt: time('deleted_at'),
  createdAt: time('created_at').notNull().defaultNow(),
}, t => [
  index('avatar_cleanup_jobs_pending_idx').on(t.deleteAfter, t.avatarUrl).where(sql`${t.deletedAt} IS NULL`),
]);

export type AvatarCleanupJob = typeof avatarCleanupJobs.$inferSelect;
