import { useEffect, useState } from 'react'
import { Plus, Briefcase, LogOut, CheckCircle2 } from 'lucide-react'
import { useAuthStore } from '../../auth'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import { WorkspaceCard } from '../components/WorkspaceCard'
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal'
import type { Workspace } from '../types/workspace.types'

export function WorkspacePage() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  const workspaces = useWorkspaceStore((state) => state.workspaces)
  const fetchWorkspaces = useWorkspaceStore((state) => state.fetchWorkspaces)
  const isLoading = useWorkspaceStore((state) => state.isLoading)
  const errorMessage = useWorkspaceStore((state) => state.errorMessage)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [successBanner, setSuccessBanner] = useState<string | null>(null)

  useEffect(() => {
    fetchWorkspaces()
  }, [fetchWorkspaces])

  const handleCreated = (newWorkspace: Workspace) => {
    setSuccessBanner(
      `Đã tạo thành công Không gian làm việc "${newWorkspace.name}"! Bạn đã được cấp quyền Admin.`
    )
    setTimeout(() => {
      setSuccessBanner(null)
    }, 5000)
  }

  return (
    <div className="min-h-screen bg-[#0b0f19] text-gray-100 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-gray-800/80 bg-gray-950/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 shadow-md shadow-indigo-500/20">
              <Briefcase className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent">
                FlowBoard
              </span>
              <span className="hidden sm:inline-block ml-2 text-xs px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium">
                Workspace
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-xs font-semibold text-indigo-300">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
              </div>
              <span className="hidden sm:inline-block text-sm font-medium text-gray-300">
                {user?.name || user?.email || 'Người dùng'}
              </span>
            </div>

            <button
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-800 bg-gray-900 px-3 py-1.5 text-xs font-medium text-gray-400 hover:bg-gray-800 hover:text-gray-200 transition-colors"
              title="Đăng xuất khỏi hệ thống"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {/* Success Banner */}
        {successBanner && (
          <div
            role="status"
            className="mb-6 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200 shadow-lg shadow-emerald-950/50 animate-fadeIn"
          >
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{successBanner}</span>
          </div>
        )}

        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b border-gray-800/80">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Không gian làm việc
            </h1>
            <p className="mt-1 text-sm text-gray-400">
              Quản lý và tổ chức các bảng công việc của bạn và đội ngũ
            </p>
          </div>

          <button
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 hover:shadow-indigo-500/35 focus-visible:outline-2 focus-visible:outline-indigo-400 transition-all duration-150 active:scale-95"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Tạo Workspace</span>
          </button>
        </div>

        {/* Workspace List Section */}
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
              Danh sách của bạn ({workspaces.length})
            </h2>
          </div>

          {errorMessage && (
            <p role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
              {errorMessage}
            </p>
          )}

          {isLoading && workspaces.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-xl border border-gray-800/80 bg-gray-900/30 p-5 animate-pulse"
                />
              ))}
            </div>
          ) : workspaces.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-800 py-16 px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-800/60 text-gray-500 mb-4">
                <Briefcase className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="text-base font-medium text-gray-200">
                Chưa có Không gian làm việc nào
              </h3>
              <p className="mt-1 text-sm text-gray-500 max-w-sm">
                Hãy bắt đầu bằng cách tạo Không gian làm việc đầu tiên để cộng tác cùng đồng đội.
              </p>
              <button
                onClick={() => setIsModalOpen(true)}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tạo Workspace đầu tiên</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {workspaces.map((ws) => (
                <WorkspaceCard key={ws.id} workspace={ws} />
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Modal tạo Workspace */}
      <CreateWorkspaceModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCreated={handleCreated}
      />
    </div>
  )
}

export default WorkspacePage
