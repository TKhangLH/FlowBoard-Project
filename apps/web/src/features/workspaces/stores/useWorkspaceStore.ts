import { apiSessionRevision } from '../../auth/apiSession'
import { create } from 'zustand'
import type { CreateWorkspaceInput, GuestWorkspace, Workspace, WorkspaceState } from '../types/workspace.types'
import { generateSlug } from '../utils/slugify'
import { apiRequest, ApiError } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

interface WorkspaceResponse {
  data: {
    memberWorkspaces: Array<{
    id: string
    name: string
    slug: string
    description: string | null
    ownerId: string
    createdAt: string
    role: 'OWNER' | 'ADMIN' | 'MEMBER'
    memberCount: number
    guestCount?: number
    }>
    guestWorkspaces: GuestWorkspace[]
  }
}

interface CreateWorkspaceResponse {
  data: {
    id: string
    name: string
    slug: string
    description: string | null
    ownerId: string
    createdAt: string
  }
}

function mapWorkspace(workspace: WorkspaceResponse['data']['memberWorkspaces'][number]): Workspace {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description ?? '',
    role: workspace.role === 'OWNER' ? 'Owner' : workspace.role === 'ADMIN' ? 'Admin' : 'Member',
    createdBy: workspace.ownerId,
    createdAt: workspace.createdAt,
    memberCount: workspace.memberCount,
    guestCount: workspace.guestCount ?? 0,
  }
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof TypeError) return 'Không thể kết nối máy chủ. Hãy kiểm tra API đang chạy.'
  return fallback
}

let workspaceRead = 0

export const useWorkspaceStore = create<WorkspaceState>()(
  (set) => ({
    workspaces: [],
    guestWorkspaces: [],
    currentWorkspace: null,
    isLoading: false,
    errorMessage: null,

    fetchWorkspaces: async (): Promise<void> => {
        const request = ++workspaceRead
        const revision = apiSessionRevision()
        const current = () => request === workspaceRead && revision === apiSessionRevision()
        set({ isLoading: true, errorMessage: null })
        try {
          const session = useAuthStore.getState()
          const response = await apiRequest<WorkspaceResponse>(
            '/api/workspaces',
            {},
            {
              accessToken: session.token,
              onAccessToken: (token) => useAuthStore.setState({ token }),
              onUnauthorized: () => useAuthStore.setState({
                user: null,
                token: null,
                isAuthenticated: false,
              }),
            },
          )
          if (!current()) return
          const workspaces = response.data.memberWorkspaces.map(mapWorkspace)
          set((state) => ({
            workspaces,
            guestWorkspaces: response.data.guestWorkspaces ?? [],
            currentWorkspace: workspaces.find((workspace) =>
              workspace.id === state.currentWorkspace?.id,
            ) ?? workspaces[0] ?? null,
            isLoading: false,
          }))
        } catch (error) {
          if (!current()) return
          set({
            isLoading: false,
            errorMessage: getApiErrorMessage(
              error,
              'Không thể tải danh sách Không gian làm việc. Vui lòng thử lại.',
            ),
          })
        }
    },

    createWorkspace: async (input: CreateWorkspaceInput): Promise<Workspace | null> => {
        set({ isLoading: true, errorMessage: null })
        try {
          const slug = input.slug?.trim() || generateSlug(input.name)
          const session = useAuthStore.getState()
          const response = await apiRequest<CreateWorkspaceResponse>(
            '/api/workspaces',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: input.name.trim(),
                slug,
                description: input.description?.trim() || undefined,
              }),
            },
            {
              accessToken: session.token,
              onAccessToken: (token) => useAuthStore.setState({ token }),
              onUnauthorized: () => useAuthStore.setState({
                user: null,
                token: null,
                isAuthenticated: false,
              }),
            },
          )
          const newWorkspace: Workspace = {
            id: response.data.id,
            name: response.data.name,
            slug: response.data.slug,
            description: response.data.description ?? '',
            role: 'Owner',
            createdBy: response.data.ownerId,
            createdAt: response.data.createdAt,
            memberCount: 1,
            guestCount: 0,
          }

          set((state) => ({
            workspaces: [newWorkspace, ...state.workspaces],
            currentWorkspace: newWorkspace,
            isLoading: false,
            errorMessage: null,
          }))

          return newWorkspace
        } catch (error) {
          set({
            isLoading: false,
            errorMessage: getApiErrorMessage(
              error,
              'Lỗi khi tạo Không gian làm việc. Vui lòng thử lại.',
            ),
          })
          return null
        }
    },

    setCurrentWorkspace: (workspace: Workspace | null) => {
      set({ currentWorkspace: workspace })
    },

    clearError: () => {
      set({ errorMessage: null })
    },
  }),
)
