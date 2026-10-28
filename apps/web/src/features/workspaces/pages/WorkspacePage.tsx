import { useEffect, useState } from 'react'
import { Plus, Briefcase, LogOut, CheckCircle2 } from 'lucide-react'
import { useAuthStore } from '../../auth'
import { AppHeader, PageContainer, PageHeading } from '../../../shared'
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
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}>
      {/* Top Navigation Bar */}
      <AppHeader badge="Workspace">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-xs font-semibold text-indigo-300">
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </div>
            <span
              className="hidden sm:inline-block text-sm font-medium"
              style={{ color: 'var(--clr-text-muted)' }}
            >
              {user?.name || user?.email || 'Người dùng'}
            </span>
          </div>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
            style={{
              borderColor: 'var(--clr-border)',
              backgroundColor: 'var(--clr-surface-page)',
              color: 'var(--clr-text-muted)',
            }}
            title="Đăng xuất khỏi hệ thống"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Đăng xuất</span>
          </button>
        </div>
      </AppHeader>

      {/* Main Content */}
      <PageContainer className="flex-1">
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
        <div
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b"
          style={{ borderColor: 'var(--clr-border)' }}
        >
          <PageHeading
            title="Không gian làm việc"
            description="Quản lý và tổ chức các bảng công việc của bạn và đội ngũ"
          />

          <button
            type="button"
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
            <h2
              className="text-sm font-semibold uppercase tracking-wider"
              style={{ color: 'var(--clr-text-muted)' }}
            >
              Danh sách của bạn ({workspaces.length})
            </h2>
          </div>

          {errorMessage && (
            <p role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-300">
              {errorMessage}
            </p>
          )}

          {isLoading && workspaces.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-xl border p-5 animate-pulse"
                  style={{
                    borderColor: 'var(--clr-border)',
                    backgroundColor: 'var(--clr-surface-column)',
                  }}
                />
              ))}
            </div>
          ) : workspaces.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center rounded-2xl border border-dashed py-16 px-4 text-center"
              style={{ borderColor: 'var(--clr-border)' }}
            >
              <div
                className="flex h-12 w-12 items-center justify-center rounded-xl mb-4"
                style={{
                  backgroundColor: 'var(--clr-surface-badge)',
                  color: 'var(--clr-text-muted)',
                }}
              >
                <Briefcase className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="text-base font-medium" style={{ color: 'var(--clr-text)' }}>
                Chưa có Không gian làm việc nào
              </h3>
              <p className="mt-1 text-sm max-w-sm" style={{ color: 'var(--clr-text-muted)' }}>
                Hãy bắt đầu bằng cách tạo Không gian làm việc đầu tiên để cộng tác cùng đồng đội.
              </p>
              <button
                type="button"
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
      </PageContainer>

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
