export type WorkspaceRole = 'Owner' | 'Admin' | 'Member'
export interface GuestWorkspace { id: string; name: string; boards: { id: string; name: string; role: string }[] }

export interface Workspace {
  id: string
  name: string
  slug: string
  description?: string
  role: WorkspaceRole
  createdBy?: string
  createdAt: string
  memberCount?: number
  guestCount?: number
}

export interface CreateWorkspaceInput {
  name: string
  slug?: string
  description?: string
}

export interface WorkspaceState {
  workspaces: Workspace[]
  guestWorkspaces: GuestWorkspace[]
  currentWorkspace: Workspace | null
  isLoading: boolean
  errorMessage: string | null

  // Actions
  fetchWorkspaces: () => Promise<void>
  createWorkspace: (input: CreateWorkspaceInput) => Promise<Workspace | null>
  setCurrentWorkspace: (workspace: Workspace | null) => void
  clearError: () => void
}
