import { useEffect, useState } from 'react'
import { Plus, Briefcase, LogOut, CheckCircle2, ArrowLeft, Layout } from 'lucide-react'
import { useAuthStore } from '../../auth'
import { AppHeader, PageContainer, PageHeading } from '../../../shared'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import { WorkspaceCard } from '../components/WorkspaceCard'
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal'
import type { Workspace } from '../types/workspace.types'
import {
  useBoardStore,
  BoardGrid,
  KanbanBoard,
  CreateBoardModal,
  type Board,
} from '../../boards'

export function WorkspacePage() {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  const workspaces = useWorkspaceStore((state) => state.workspaces)
  const fetchWorkspaces = useWorkspaceStore((state) => state.fetchWorkspaces)
  const isWorkspaceLoading = useWorkspaceStore((state) => state.isLoading)
  const workspaceError = useWorkspaceStore((state) => state.errorMessage)

  // Quản lý Workspace đang chọn & Board đang mở
  const [selectedWorkspace, setSelectedWorkspace] = useState<Workspace | null>(null)
  const currentBoardId = useBoardStore((state) => state.currentBoardId)
  const setCurrentBoardId = useBoardStore((state) => state.setCurrentBoardId)
  const getBoardsByWorkspace = useBoardStore((state) => state.getBoardsByWorkspace)
  const getBoardById = useBoardStore((state) => state.getBoardById)

  // State Modal
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false)
  const [isBoardModalOpen, setIsBoardModalOpen] = useState(false)
  const [successBanner, setSuccessBanner] = useState<string | null>(null)

  useEffect(() => {
    fetchWorkspaces()
  }, [fetchWorkspaces])

  // Lấy Board hiện tại nếu đang xem bảng
  const currentBoard = currentBoardId ? getBoardById(currentBoardId) : null

  // Danh sách Board thuộc Workspace đang chọn
  const workspaceBoards: Board[] = selectedWorkspace
    ? getBoardsByWorkspace(selectedWorkspace.id)
    : []

  const handleWorkspaceCreated = (newWorkspace: Workspace) => {
    setSuccessBanner(
      `Đã tạo thành công Không gian làm việc "${newWorkspace.name}"! Bạn đã được cấp quyền Admin.`
    )
    setTimeout(() => {
      setSuccessBanner(null)
    }, 5000)
  }

  const handleBoardCreated = (newBoard: Board) => {
    setSuccessBanner(
      `Đã tạo thành công bảng "${newBoard.name}"! Bạn đã được gán quyền Admin.`
    )
    // Scenario 1: Giao diện chuyển hướng vào bên trong bảng vừa tạo
    setCurrentBoardId(newBoard.id)
    setTimeout(() => {
      setSuccessBanner(null)
    }, 5000)
  }

  // Định dạng độ rộng trang: Kanban board dùng fluid, các trang danh sách dùng contained
  const containerWidth = currentBoard ? 'fluid' : 'contained'

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}>
      {/* Top Navigation Bar */}
      <AppHeader
        badge={
          currentBoard
            ? 'Bảng Kanban'
            : selectedWorkspace
            ? selectedWorkspace.name
            : 'Workspace'
        }
        width={containerWidth}
      >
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
      <PageContainer width={containerWidth} className="flex-1">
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

        {/* 1. VIEW BÊN TRONG BẢNG (KANBAN VIEW) */}
        {currentBoard ? (
          <KanbanBoard
            board={currentBoard}
            onBack={() => setCurrentBoardId(null)}
          />
        ) : selectedWorkspace ? (
          /* 2. VIEW BÊN TRONG WORKSPACE (DANH SÁCH BẢNG) */
          <div>
            {/* Nút quay lại danh sách Workspace */}
            <div className="mb-4">
              <button
                type="button"
                onClick={() => setSelectedWorkspace(null)}
                className="-ml-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-gray-300 transition-colors hover:bg-[#1b2230] hover:text-gray-50 focus-visible:outline-2 focus-visible:outline-indigo-400"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Danh sách Không gian làm việc</span>
              </button>
            </div>

            {/* Page Header của Workspace */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b border-gray-800/80">
              <PageHeading
                title={selectedWorkspace.name}
                description={
                  selectedWorkspace.description ||
                  'Không gian làm việc tổ chức các bảng dự án và nhiệm vụ của bạn'
                }
              />

              {/* Nút "Tạo bảng mới" theo kịch bản PBI-008 */}
              <button
                type="button"
                onClick={() => setIsBoardModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 hover:shadow-indigo-500/35 focus-visible:outline-2 focus-visible:outline-indigo-400 transition-all duration-150 active:scale-95"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tạo bảng mới</span>
              </button>
            </div>

            {/* Danh sách các bảng thuộc Workspace này */}
            <div className="mt-8">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">
                  Các bảng công việc ({workspaceBoards.length})
                </h2>
              </div>

              {workspaceBoards.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-800 py-16 px-4 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gray-800/60 text-gray-500 mb-4">
                    <Layout className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-medium text-gray-200">
                    Chưa có Bảng công việc nào trong Không gian này
                  </h3>
                  <p className="mt-1 text-sm text-gray-500 max-w-sm">
                    Hãy bắt đầu bằng cách tạo Bảng đầu tiên để quản lý danh sách và thẻ công việc.
                  </p>
                  <button
                    onClick={() => setIsBoardModalOpen(true)}
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tạo bảng mới</span>
                  </button>
                </div>
              ) : (
                <BoardGrid
                  boards={workspaceBoards}
                  onSelect={(boardId) => setCurrentBoardId(boardId)}
                />
              )}
            </div>

            {/* Modal tạo Board mới */}
            <CreateBoardModal
              isOpen={isBoardModalOpen}
              workspaceId={selectedWorkspace.id}
              workspaceName={selectedWorkspace.name}
              onClose={() => setIsBoardModalOpen(false)}
              onCreated={handleBoardCreated}
            />
          </div>
        ) : (
          /* 3. VIEW DANH SÁCH WORKSPACE TỔNG */
          <div>
            {/* Page Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-8 border-b border-gray-800/80">
              <PageHeading
                title="Không gian làm việc"
                description="Chọn một Không gian làm việc để quản lý các bảng dự án và thành viên"
              />

              <button
                onClick={() => setIsWorkspaceModalOpen(true)}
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

              {workspaceError && (
                <p role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                  {workspaceError}
                </p>
              )}

              {isWorkspaceLoading && workspaces.length === 0 ? (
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
                    onClick={() => setIsWorkspaceModalOpen(true)}
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tạo Workspace đầu tiên</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {workspaces.map((ws) => (
                    <WorkspaceCard
                      key={ws.id}
                      workspace={ws}
                      onSelect={(selected) => setSelectedWorkspace(selected)}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Modal tạo Workspace */}
            <CreateWorkspaceModal
              isOpen={isWorkspaceModalOpen}
              onClose={() => setIsWorkspaceModalOpen(false)}
              onCreated={handleWorkspaceCreated}
            />
          </div>
        )}
      </PageContainer>
    </div>
  )
}

export default WorkspacePage
