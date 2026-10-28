export type WorkspaceRole = 'Admin' | 'Member'

export interface Workspace {
  id: string
  name: string
  slug: string
  description?: string
  role: WorkspaceRole
  createdBy?: string
  createdAt: string
  memberCount?: number
}

export interface CreateWorkspaceInput {
  name: string
  slug?: string
  description?: string
}

export interface WorkspaceState {
  workspaces: Workspace[]
  currentWorkspace: Workspace | null
  isLoading: boolean
  errorMessage: string | null

  // Actions
  fetchWorkspaces: () => Promise<void>
  createWorkspace: (input: CreateWorkspaceInput) => Promise<Workspace | null>
  setCurrentWorkspace: (workspace: Workspace | null) => void
  clearError: () => void
}
