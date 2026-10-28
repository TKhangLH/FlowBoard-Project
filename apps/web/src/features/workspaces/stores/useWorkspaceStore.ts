import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { CreateWorkspaceInput, Workspace, WorkspaceState } from '../types/workspace.types'
import { generateSlug } from '../utils/slugify'

const INITIAL_WORKSPACES: Workspace[] = [
  {
    id: 'ws-default-1',
    name: 'FlowBoard Core Team',
    slug: 'flowboard-core-team',
    description: 'Không gian làm việc phát triển hệ thống FlowBoard',
    role: 'Admin',
    createdAt: new Date().toISOString(),
    memberCount: 5,
  },
  {
    id: 'ws-default-2',
    name: 'Dự án Khách hàng Demo',
    slug: 'du-an-khach-hang-demo',
    description: 'Không gian thử nghiệm và demo sản phẩm',
    role: 'Member',
    createdAt: new Date().toISOString(),
    memberCount: 3,
  },
]

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      workspaces: INITIAL_WORKSPACES,
      currentWorkspace: INITIAL_WORKSPACES[0] || null,
      isLoading: false,
      errorMessage: null,

      fetchWorkspaces: async (): Promise<void> => {
        set({ isLoading: true, errorMessage: null })
        try {
          // TODO: Replace with actual API call (GET /api/workspaces) when backend is connected
          // Mô phỏng độ trễ mạng
          await new Promise((resolve) => setTimeout(resolve, 300))
          set({ isLoading: false })
        } catch {
          set({
            isLoading: false,
            errorMessage: 'Không thể tải danh sách Không gian làm việc. Vui lòng thử lại.',
          })
        }
      },

      createWorkspace: async (input: CreateWorkspaceInput): Promise<Workspace | null> => {
        set({ isLoading: true, errorMessage: null })
        try {
          // TODO: Replace with actual API call (POST /api/workspaces) when backend is connected
          await new Promise((resolve) => setTimeout(resolve, 400))

          const slug = input.slug?.trim() || generateSlug(input.name)

          // Theo kịch bản BDD Scenario 1: Người dùng tự động được gán vai trò "Admin"
          const newWorkspace: Workspace = {
            id: `ws-${Date.now()}`,
            name: input.name.trim(),
            slug,
            description: input.description?.trim() || '',
            role: 'Admin',
            createdAt: new Date().toISOString(),
            memberCount: 1,
          }

          set((state) => ({
            workspaces: [newWorkspace, ...state.workspaces],
            currentWorkspace: newWorkspace,
            isLoading: false,
            errorMessage: null,
          }))

          return newWorkspace
        } catch {
          set({
            isLoading: false,
            errorMessage: 'Lỗi khi tạo Không gian làm việc. Vui lòng thử lại.',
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
    {
      name: 'flowboard-workspaces-storage',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        workspaces: state.workspaces,
        currentWorkspace: state.currentWorkspace,
      }),
    }
  )
)
