import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './db/db.js';
import {
  loginAttempts,
  refreshTokens,
  users,
  workspaces,
  workspaceMembers,
  boardMembers,
  boards,
  type WorkspaceMember,
  type Workspace,
  type User,
} from './db/schema.js';

export type { User };

export type Role = 'OWNER' | 'ADMIN' | 'MEMBER';
export type GuestWorkspace = { id: string; name: string; boards: { id: string; name: string; role: string }[] };
export type WorkspaceListing = { memberWorkspaces: (Workspace & { role: Role; memberCount: number; guestCount: number })[]; guestWorkspaces: GuestWorkspace[] };

export interface WorkspaceRepository {
  createWorkspace(input: { name: string; slug: string; description?: string }, ownerId: string): Promise<Workspace>;
  listWorkspacesByUser(userId: string): Promise<WorkspaceListing>;
  getWorkspaceById(workspaceId: string, userId: string): Promise<(Workspace & { role: Role }) | null>;
  updateWorkspace(
    workspaceId: string,
    input: { name?: string; description?: string },
    userId: string,
    invokerRole: Role,
  ): Promise<Workspace | null>;
  deleteWorkspace(workspaceId: string, userId: string): Promise<boolean>;
  getMemberRole(workspaceId: string, userId: string): Promise<Role | null>;
  addMember(workspaceId: string, userId: string, role: Role, invokerId: string): Promise<void>;
  updateMemberRole(workspaceId: string, userId: string, role: Role, invokerId: string): Promise<boolean>;
  removeMember(workspaceId: string, userId: string, invokerId: string): Promise<boolean>;
  listMembers(workspaceId: string, invokerId: string): Promise<{ members: (WorkspaceMember & { user: Pick<User, 'id' | 'fullName' | 'email'> })[]; guests: { id: string; fullName: string; boards: { id: string; name: string; role: string }[] }[] }>;
}

export function createWorkspaceRepository(db: Database): WorkspaceRepository {
  return {
    async createWorkspace(input, ownerId) {
      const workspace = await db.transaction(async tx => {
        const [ws] = await tx.insert(workspaces).values({ ...input, ownerId }).returning();
        await tx.insert(workspaceMembers).values({
          workspaceId: ws.id,
          userId: ownerId,
          role: 'OWNER',
        });
        return ws;
      });
      return workspace;
    },

    async listWorkspacesByUser(userId) {
      const memberWorkspaces = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          description: workspaces.description,
          ownerId: workspaces.ownerId,
          createdAt: workspaces.createdAt,
          updatedAt: workspaces.updatedAt,
          role: workspaceMembers.role,
          memberCount: sql<number>`(
            select count(*)::int from ${workspaceMembers} as members
            where members.workspace_id = ${workspaces.id}
          )`,
          guestCount: sql<number>`case when ${workspaceMembers.role} in ('OWNER', 'ADMIN') then (
            select count(distinct guest_members.user_id)::int
            from ${boards} guest_boards
            inner join ${boardMembers} guest_members on guest_members.board_id = guest_boards.id
            where guest_boards.workspace_id = ${workspaces.id}
              and guest_boards.is_archived = false
              and not exists (select 1 from ${workspaceMembers} wm where wm.workspace_id = ${workspaces.id} and wm.user_id = guest_members.user_id)
          ) else 0 end`,
        })
        .from(workspaces)
        .innerJoin(workspaceMembers, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(eq(workspaceMembers.userId, userId))
        .then(rows => rows.map(row => ({ ...row, role: row.role as Role })));
      const guestRows = await db.select({ workspaceId: workspaces.id, workspaceName: workspaces.name,
        boardId: boards.id, boardName: boards.name, role: boardMembers.role })
        .from(boardMembers).innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .innerJoin(workspaces, eq(workspaces.id, boards.workspaceId))
        .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, workspaces.id), eq(workspaceMembers.userId, userId)))
        .where(and(eq(boardMembers.userId, userId), sql`${workspaceMembers.userId} IS NULL`, eq(boards.isArchived, false)));
      const guestMap = new Map<string, { id: string; name: string; boards: { id: string; name: string; role: string }[] }>();
      for (const row of guestRows) {
        const group = guestMap.get(row.workspaceId) ?? { id: row.workspaceId, name: row.workspaceName, boards: [] };
        group.boards.push({ id: row.boardId, name: row.boardName, role: row.role });
        guestMap.set(row.workspaceId, group);
      }
      return { memberWorkspaces, guestWorkspaces: [...guestMap.values()] };
    },

    async getWorkspaceById(workspaceId, userId) {
      const [row] = await db
        .select({
          id: workspaces.id,
          name: workspaces.name,
          slug: workspaces.slug,
          description: workspaces.description,
          ownerId: workspaces.ownerId,
          createdAt: workspaces.createdAt,
          updatedAt: workspaces.updatedAt,
          role: workspaceMembers.role,
        })
        .from(workspaces)
        .innerJoin(workspaceMembers, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(and(eq(workspaces.id, workspaceId), eq(workspaceMembers.userId, userId)));
      return (row ?? null) as (Workspace & { role: Role }) | null;
    },
    async updateWorkspace(workspaceId, input, userId, invokerRole) {
      const memberRole = await this.getMemberRole(workspaceId, userId);
      if (!memberRole) return null;
      if (invokerRole === 'MEMBER') return null;
      const [updated] = await db
        .update(workspaces)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(workspaces.id, workspaceId))
        .returning();
      return updated ?? null;
    },

    async deleteWorkspace(workspaceId, userId) {
      const memberRole = await this.getMemberRole(workspaceId, userId);
      if (!memberRole || memberRole !== 'OWNER') return false;
      await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
      return true;
    },

    async getMemberRole(workspaceId, userId) {
      const [row] = await db.select({ role: workspaceMembers.role }).from(workspaceMembers).where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)),
      );
      return (row?.role as Role) ?? null;
    },

    async addMember(workspaceId, userId, role, invokerId) {
      const invokerRole = await this.getMemberRole(workspaceId, invokerId);
      if (!invokerRole || (invokerRole !== 'OWNER' && invokerRole !== 'ADMIN')) throw new Error('Forbidden');
      await db.insert(workspaceMembers).values({ workspaceId, userId, role });
    },

    async updateMemberRole(workspaceId, userId, role, invokerId) {
      const invokerRole = await this.getMemberRole(workspaceId, invokerId);
      if (!invokerRole || invokerRole !== 'OWNER') return false;
      const target = await this.getMemberRole(workspaceId, userId);
      if (target === 'OWNER') return false;
      await db.update(workspaceMembers).set({ role }).where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)),
      );
      return true;
    },
    async removeMember(workspaceId, userId, invokerId) {
      const invokerRole = await this.getMemberRole(workspaceId, invokerId);
      if (!invokerRole) return false;
      const targetRole = await this.getMemberRole(workspaceId, userId);
      if (!targetRole) return false;
      if (invokerId !== userId && invokerRole !== 'OWNER') return false;
      const ws = await db.select({ ownerId: workspaces.ownerId }).from(workspaces).where(eq(workspaces.id, workspaceId));
      if (ws[0]?.ownerId === userId) return false;
      await db.delete(workspaceMembers).where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)),
      );
      return true;
    },

    async listMembers(workspaceId, invokerId) {
      const invokerRole = await this.getMemberRole(workspaceId, invokerId);
      if (!invokerRole) throw new Error('Forbidden');
      const members = await db
        .select({
          id: workspaceMembers.id,
          workspaceId: workspaceMembers.workspaceId,
          userId: workspaceMembers.userId,
          role: workspaceMembers.role,
          joinedAt: workspaceMembers.joinedAt,
          user: {
            id: users.id,
            fullName: users.fullName,
            email: users.email,
          },
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(users.id, workspaceMembers.userId))
        .where(eq(workspaceMembers.workspaceId, workspaceId));
      if (invokerRole !== 'OWNER' && invokerRole !== 'ADMIN') return { members, guests: [] };
      const rows = await db.select({ id: users.id, fullName: users.fullName, boardId: boards.id,
        boardName: boards.name, role: boardMembers.role })
        .from(boardMembers).innerJoin(boards, eq(boards.id, boardMembers.boardId))
        .innerJoin(users, eq(users.id, boardMembers.userId))
        .leftJoin(workspaceMembers, and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, users.id)))
        .where(and(eq(boards.workspaceId, workspaceId), sql`${workspaceMembers.userId} IS NULL`, eq(boards.isArchived, false)));
      const guests = new Map<string, { id: string; fullName: string; boards: { id: string; name: string; role: string }[] }>();
      for (const row of rows) {
        const guest = guests.get(row.id) ?? { id: row.id, fullName: row.fullName, boards: [] };
        guest.boards.push({ id: row.boardId, name: row.boardName, role: row.role });
        guests.set(row.id, guest);
      }
      return { members, guests: [...guests.values()] };
    },
  };
}

export type Refresh = typeof refreshTokens.$inferSelect;
export type Attempt = typeof loginAttempts.$inferSelect;

export interface AuthTransaction {
  lockAttempt(identifierHash: string, now: Date): Promise<Attempt>;
  findUser(email: string): Promise<User | undefined>;
  createUser?(input: { fullName: string; email: string; passwordHash: string; now: Date }): Promise<User>;
  google?: {
    lockSubject(subject: string): Promise<void>;
    findUserId(subject: string): Promise<string | undefined>;
    findByUser(userId: string): Promise<{ subject: string; email: string | null } | undefined>;
    createUser(input: { fullName: string; email: string; now: Date }): Promise<User | undefined>;
    linkUser(subject: string, userId: string, email: string): Promise<boolean>;
    updateEmail(subject: string, email: string): Promise<void>;
    unlinkUser(subject: string, userId: string): Promise<void>;
  };
  updateProfile?(userId: string, input: { fullName?: string; avatarUrl?: string | null; now: Date }): Promise<User | undefined>;
  enqueueAvatarCleanup?(avatarUrl: string, deleteAfter: Date): Promise<void>;
  updatePassword?(userId: string, input: { passwordHash: string; now: Date }): Promise<User | undefined>;
  lockUser(id: string): Promise<User | undefined>;
  saveAttempt(attempt: Attempt): Promise<void>;
  saveLoginState(user: User): Promise<void>;
  findRefresh(id: string): Promise<Refresh | undefined>;
  insertRefresh(token: Refresh): Promise<void>;
  useRefresh(id: string, now: Date): Promise<void>;
  revokeFamily(userId: string, familyId: string, now: Date): Promise<void>;
}

export interface Repository {
  transaction<T>(work: (tx: AuthTransaction) => Promise<T>): Promise<T>;
  userExists(id: string, authVersion?: number): Promise<boolean>;
  cleanupAttempts(cutoff: Date, now: Date, limit: number): Promise<number>;
  scheduleAvatarCleanup?(avatarUrl: string, deleteAfter: Date): Promise<void>;
  cleanupAvatars?(
    remove: (avatarUrl: string) => Promise<void>,
    now: Date,
    limit?: number,
    onlyUrl?: string,
  ): Promise<{ deleted: number; failed: number }>;
}

export type Transaction = AuthTransaction;
