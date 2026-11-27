import { useEffect, useState, useCallback } from 'react'
import { Plus, Briefcase, LogOut, CheckCircle2, ArrowLeft, Layout } from 'lucide-react'
import { useAuthStore, EmailVerificationBanner } from '../../auth'
import { NotificationBell } from '../../notifications'
import { AppHeader, PageContainer, PageHeading, formatRoleLabel } from '../../../shared'
import { useWorkspaceStore } from '../stores/useWorkspaceStore'
import { WorkspaceCard } from '../components/WorkspaceCard'
import { CreateWorkspaceModal } from '../components/CreateWorkspaceModal'
import type { Workspace } from '../types/workspace.types'
import { InviteMembersButton } from '../../invitations/InviteMembersModal'
import {
  useBoardStore,
  BoardGrid,
  KanbanBoard,
  CreateBoardModal,
  ConfirmActionModal,
  ArchivedBoardsList,
  boardArchiveApi,
  type Board,
  type ArchivedBoard,
  type ConfirmActionType,
} from '../../boards'

export function WorkspacePage({ initialWorkspaceId }: { initialWorkspaceId?: string }) {
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  const workspaces = useWorkspaceStore((state) => state.workspaces)
  const guestWorkspaces = useWorkspaceStore((state) => state.guestWorkspaces)
  const fetchWorkspaces = useWorkspaceStore((state) => state.fetchWorkspaces)
  const isWorkspaceLoading = useWorkspaceStore((state) => state.isLoading)
  const workspaceError = useWorkspaceStore((state) => state.errorMessage)

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(initialWorkspaceId ?? null)
  const selectedWorkspace = workspaces.find(workspace => workspace.id === selectedWorkspaceId) ?? null
  const currentBoardId = useBoardStore((state) => state.currentBoardId)
  const setCurrentBoardId = useBoardStore((state) => state.setCurrentBoardId)
  const boards = useBoardStore((state) => state.boards)
  const fetchBoards = useBoardStore((state) => state.fetchBoards)
  const isBoardLoading = useBoardStore((state) => state.isLoading)
  const boardError = useBoardStore((state) => state.errorMessage)

  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false)
  const [isBoardModalOpen, setIsBoardModalOpen] = useState(false)
  const [successBanner, setSuccessBanner] = useState<string | null>(() => {
    const notice = sessionStorage.getItem('flowboard.invitation.notice')
    if (notice) sessionStorage.removeItem('flowboard.invitation.notice')
    return notice
  })

  const [archivedBoards, setArchivedBoards] = useState<ArchivedBoard[]>([])
  const [isArchivedLoading, setIsArchivedLoading] = useState(false)
  const [archivedError, setArchivedError] = useState<string | null>(null)

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean
    actionType: ConfirmActionType
    board: Board | ArchivedBoard | null
  }>({
    isOpen: false,
    actionType: 'archive',
    board: null,
  })
  const [isActionLoading, setIsActionLoading] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const fetchArchivedBoards = useCallback(async (workspaceId: string) => {
    setIsArchivedLoading(true)
    setArchivedError(null)
    try {
      const data = await boardArchiveApi.getArchivedBoards(workspaceId)
      setArchivedBoards(data)
    } catch (err) {
      setArchivedError(
        err instanceof Error ? err.message : 'Lỗi khi tải danh sách Board đã lưu trữ'
      )
    } finally {
      setIsArchivedLoading(false)
    }
  }, [])

  useEffect(() => {
    if (initialWorkspaceId) useBoardStore.getState().setCurrentBoardId(null)
  }, [initialWorkspaceId])

  useEffect(() => {
    void fetchWorkspaces()
  }, [fetchWorkspaces])

  useEffect(() => {
    if (!successBanner) return
    const timer = window.setTimeout(() => setSuccessBanner(null), 5000)
    return () => window.clearTimeout(timer)
  }, [successBanner])

  useEffect(() => {
    if (selectedWorkspace) {
      void fetchBoards(selectedWorkspace.id)
      void fetchArchivedBoards(selectedWorkspace.id)
    }
  }, [fetchBoards, fetchArchivedBoards, selectedWorkspace])

  const handleOpenArchiveModal = (board: Board) => {
    setActionError(null)
    setConfirmModal({ isOpen: true, actionType: 'archive', board })
  }

  const handleOpenRestoreModal = (board: ArchivedBoard) => {
    setActionError(null)
    setConfirmModal({ isOpen: true, actionType: 'restore', board })
  }

  const handleOpenDeleteModal = (board: Board | ArchivedBoard) => {
    setActionError(null)
    setConfirmModal({ isOpen: true, actionType: 'delete', board })
  }

  const handleConfirmAction = async () => {
    if (!confirmModal.board || !selectedWorkspace) return
    const { actionType, board } = confirmModal
    setIsActionLoading(true)
    setActionError(null)

    try {
      if (actionType === 'archive') {
        await boardArchiveApi.archiveBoard(board.id)
        setSuccessBanner(`Đã lưu trữ thành công bảng "${board.name}"!`)
      } else if (actionType === 'restore') {
        await boardArchiveApi.restoreBoard(board.id)
        setSuccessBanner(`Đã khôi phục thành công bảng "${board.name}"!`)
      } else if (actionType === 'delete') {
        await boardArchiveApi.deleteBoardPermanently(board.id)
        setSuccessBanner(`Đã xóa vĩnh viễn bảng "${board.name}"!`)
      }

      if (currentBoardId === board.id) {
        setCurrentBoardId(null)
      }

      setConfirmModal({ isOpen: false, actionType: 'archive', board: null })
      void fetchBoards(selectedWorkspace.id)
      void fetchArchivedBoards(selectedWorkspace.id)
      setTimeout(() => setSuccessBanner(null), 5000)
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Đã xảy ra lỗi trong quá trình ${
              actionType === 'archive'
                ? 'lưu trữ'
                : actionType === 'restore'
                  ? 'khôi phục'
                  : 'xóa'
            } Board. Vui lòng thử lại sau.`
      )
    } finally {
      setIsActionLoading(false)
    }
  }

  const currentBoard = currentBoardId
    ? boards.find((board) => board.id === currentBoardId) ?? null
    : null
  const workspaceBoards = selectedWorkspace
    ? boards.filter((board) => board.workspaceId === selectedWorkspace.id)
    : []
  const containerWidth = currentBoard ? 'fluid' : 'contained'

  const handleWorkspaceCreated = (newWorkspace: Workspace) => {
    setSuccessBanner(
      `Đã tạo thành công Không gian làm việc "${newWorkspace.name}"! Bạn là Owner.`
    )
    setTimeout(() => setSuccessBanner(null), 5000)
  }

  const handleBoardCreated = (newBoard: Board) => {
    setSuccessBanner(
      `Đã tạo thành công bảng "${newBoard.name}"! Bạn đã được gán quyền Admin.`
    )
    setCurrentBoardId(newBoard.id)
    setTimeout(() => setSuccessBanner(null), 5000)
  }

  const selectWorkspace = (workspace: Workspace | null) => {
    setCurrentBoardId(null)
    setSelectedWorkspaceId(workspace?.id ?? null)
  }

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}
    >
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
          <NotificationBell />

          <button
            type="button"
            onClick={() => {
              window.history.pushState(null, '', '/profile')
              window.dispatchEvent(new PopStateEvent('popstate'))
            }}
            className="flex items-center gap-2.5 rounded-lg p-1 transition-colors hover:bg-[var(--clr-surface-hover)] text-left"
            title="Quản lý Hồ sơ cá nhân"
            aria-label="Xem hồ sơ cá nhân"
          >
            <div className="flex h-8 w-8 overflow-hidden items-center justify-center rounded-full border border-indigo-500/30 bg-indigo-500/20 text-xs font-semibold text-indigo-300">
              {user?.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.name}
                  className="h-full w-full object-cover"
                />
              ) : user?.name ? (
                user.name.charAt(0).toUpperCase()
              ) : (
                'U'
              )}
            </div>
            <span
              className="hidden text-sm font-medium sm:inline-block"
              style={{ color: 'var(--clr-text-muted)' }}
            >
              {user?.name || user?.email || 'Người dùng'}
            </span>
          </button>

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

      <EmailVerificationBanner />

      <PageContainer width={containerWidth} className="flex-1">
        {successBanner && (
          <div
            role="status"
            className="mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg animate-fadeIn"
            style={{
              borderColor: 'var(--clr-due-done-border)',
              backgroundColor: 'var(--clr-due-done-bg)',
              color: 'var(--clr-due-done-text)',
            }}
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{successBanner}</span>
          </div>
        )}

        {currentBoard ? (
          <KanbanBoard
            board={currentBoard}
            onBack={() => setCurrentBoardId(null)}
          />
        ) : selectedWorkspace ? (
          <div>
            <div className="mb-4">
              <button
                type="button"
                onClick={() => selectWorkspace(null)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-indigo-400"
                style={{ color: 'var(--clr-text-muted)' }}
                onMouseEnter={(event) => {
                  event.currentTarget.style.backgroundColor = 'var(--clr-surface-hover)'
                  event.currentTarget.style.color = 'var(--clr-text)'
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.backgroundColor = 'transparent'
                  event.currentTarget.style.color = 'var(--clr-text-muted)'
                }}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Danh sách Không gian làm việc</span>
              </button>
            </div>

            <div className="workspace-heading">
              <PageHeading
                title={selectedWorkspace.name}
                description={
                  selectedWorkspace.description ||
                  'Không gian làm việc tổ chức các bảng dự án và nhiệm vụ của bạn'
                }
              />
              <div className="workspace-heading-actions">
                <InviteMembersButton scope={{ type: 'workspace', id: selectedWorkspace.id }} name={selectedWorkspace.name} role={selectedWorkspace.role} />
                <button
                  type="button"
                  onClick={() => setIsBoardModalOpen(true)}
                  className="workspace-create-board-button"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Tạo bảng mới</span>
                </button>
              </div>
            </div>

            <div className="mt-8">
              <div className="mb-4 flex items-center justify-between">
                <h2
                  className="text-sm font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--clr-text-muted)' }}
                >
                  Các bảng công việc ({workspaceBoards.length})
                </h2>
              </div>

              {boardError && (
                <p
                  role="alert"
                  className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
                >
                  {boardError}
                </p>
              )}

              {isBoardLoading && workspaceBoards.length === 0 ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3].map((index) => (
                    <div
                      key={index}
                      className="h-44 animate-pulse rounded-xl border p-5"
                      style={{
                        borderColor: 'var(--clr-border)',
                        backgroundColor: 'var(--clr-surface-column)',
                      }}
                    />
                  ))}
                </div>
              ) : workspaceBoards.length === 0 ? (
                <div
                  className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-16 text-center"
                  style={{ borderColor: 'var(--clr-border)' }}
                >
                  <div
                    className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: 'var(--clr-surface-badge)',
                      color: 'var(--clr-text-muted)',
                    }}
                  >
                    <Layout className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-medium" style={{ color: 'var(--clr-text)' }}>
                    Chưa có Bảng công việc nào trong Không gian này
                  </h3>
                  <p className="mt-1 max-w-sm text-sm" style={{ color: 'var(--clr-text-muted)' }}>
                    Hãy bắt đầu bằng cách tạo Bảng đầu tiên để quản lý danh sách và thẻ công việc.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsBoardModalOpen(true)}
                    className="workspace-create-board-button mt-5"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tạo bảng mới</span>
                  </button>
                </div>
              ) : (
                <BoardGrid
                  boards={workspaceBoards}
                  onSelect={setCurrentBoardId}
                  onArchive={handleOpenArchiveModal}
                  onDelete={handleOpenDeleteModal}
                />
              )}

              <ArchivedBoardsList
                archivedBoards={archivedBoards}
                isLoading={isArchivedLoading}
                errorMessage={archivedError}
                onRestore={handleOpenRestoreModal}
                onDelete={handleOpenDeleteModal}
              />
            </div>

            <CreateBoardModal
              isOpen={isBoardModalOpen}
              workspaceId={selectedWorkspace.id}
              workspaceName={selectedWorkspace.name}
              onClose={() => setIsBoardModalOpen(false)}
              onCreated={handleBoardCreated}
            />

            <ConfirmActionModal
              isOpen={confirmModal.isOpen}
              actionType={confirmModal.actionType}
              boardName={confirmModal.board?.name ?? ''}
              isLoading={isActionLoading}
              errorMessage={actionError}
              onConfirm={handleConfirmAction}
              onClose={() => {
                if (!isActionLoading) {
                  setConfirmModal((prev) => ({ ...prev, isOpen: false }))
                  setActionError(null)
                }
              }}
            />
          </div>
        ) : (
          <div>
            <div className="flex flex-col gap-4 border-b border-gray-800/80 pb-8 sm:flex-row sm:items-center sm:justify-between">
              <PageHeading
                title="Không gian làm việc"
                description="Chọn một Không gian làm việc để quản lý các bảng dự án và thành viên"
              />
              <button
                type="button"
                onClick={() => setIsWorkspaceModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition-all duration-150 hover:bg-indigo-500 hover:shadow-indigo-500/35 focus-visible:outline-2 focus-visible:outline-indigo-400 active:scale-95"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Tạo Workspace</span>
              </button>
            </div>

            <div className="mt-8">
              <div className="mb-4 flex items-center justify-between">
                <h2
                  className="text-sm font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--clr-text-muted)' }}
                >
                  Danh sách của bạn ({workspaces.length})
                </h2>
              </div>

              {workspaceError && (
                <p
                  role="alert"
                  className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200"
                >
                  {workspaceError}
                </p>
              )}

              {isWorkspaceLoading && workspaces.length === 0 && guestWorkspaces.length === 0 ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {[1, 2, 3].map((index) => (
                    <div
                      key={index}
                      className="h-44 animate-pulse rounded-xl border p-5"
                      style={{
                        borderColor: 'var(--clr-border)',
                        backgroundColor: 'var(--clr-surface-column)',
                      }}
                    />
                  ))}
                </div>
              ) : workspaces.length === 0 && guestWorkspaces.length === 0 ? (
                <div
                  className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-16 text-center"
                  style={{ borderColor: 'var(--clr-border)' }}
                >
                  <div
                    className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl"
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
                  <p className="mt-1 max-w-sm text-sm" style={{ color: 'var(--clr-text-muted)' }}>
                    Hãy bắt đầu bằng cách tạo Không gian làm việc đầu tiên để cộng tác cùng đồng đội.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsWorkspaceModalOpen(true)}
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Tạo Workspace đầu tiên</span>
                  </button>
                </div>
              ) : <>
                {workspaces.length > 0 && <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {workspaces.map((workspace) => <WorkspaceCard key={workspace.id} workspace={workspace} onSelect={selectWorkspace} />)}
                </div>}
                {guestWorkspaces.length > 0 && <section className="mt-10" aria-label="Không gian làm việc của khách">
                  <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider" style={{ color: 'var(--clr-text-muted)' }}>Không gian làm việc của khách</h2>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {guestWorkspaces.map(workspace => <section key={workspace.id} className="rounded-xl border p-4" style={{ backgroundColor: 'var(--clr-surface-page)', borderColor: 'var(--clr-border)' }}>
                      <h3 className="mb-3 font-semibold" style={{ color: 'var(--clr-text)' }}>{workspace.name}</h3>
                      <ul className="space-y-2">{workspace.boards.map(board => <li key={board.id} className="flex items-center justify-between gap-3 text-sm">
                        <button type="button" className="truncate text-left text-indigo-400 hover:underline" onClick={() => { window.history.pushState(null, '', `/boards/${board.id}`); window.dispatchEvent(new PopStateEvent('popstate')) }}>{board.name}</button>
                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs" style={{ borderColor: 'var(--clr-border)', color: 'var(--clr-text-muted)' }}>{formatRoleLabel(board.role)}</span>
                      </li>)}</ul>
                    </section>)}
                  </div>
                </section>}
              </>}
            </div>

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
