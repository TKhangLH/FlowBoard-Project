import { useCallback, useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, AlertCircle, X, Check, MoreHorizontal } from 'lucide-react'
import type { BoardList } from '../types/board.types'
import { DroppableCardList } from '../dnd/BoardDragDrop'
import { AddCardForm } from './AddCardForm'
import { DeleteListConfirmModal } from './DeleteListConfirmModal'
import { useBoardStore } from '../stores/useBoardStore'
import { ArchiveButton } from '../archive/ArchiveControls'
import {
  LIST_ERROR_MESSAGES,
  LIST_NAME_MAX_LENGTH,
  BOARD_ERROR_MESSAGES,
} from '../constants/board.constants'

export interface KanbanColumnProps {
  boardId: string
  list: BoardList
  /** Vị trí cột, chỉ dùng để chọn màu chấm phân biệt (không mang ý nghĩa trạng thái). */
  index: number
  isFirst?: boolean
  isLast?: boolean
  canUpdate?: boolean
  canDelete?: boolean
  canCreateCard?: boolean
  canUpdateCard?: boolean
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
}

const DOT_COLORS = ['bg-indigo-400', 'bg-sky-400', 'bg-amber-400', 'bg-emerald-400', 'bg-rose-400']

export function KanbanColumn({
  boardId,
  list,
  index,
  canUpdate = true,
  canDelete = true,
  canCreateCard = false,
  canUpdateCard = canUpdate,
  menuOpen,
  onMenuOpenChange,
}: KanbanColumnProps) {
  const headingId = `list-title-${list.id}`
  const dotColor = DOT_COLORS[index % DOT_COLORS.length]

  const [isEditing, setIsEditing] = useState(false)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const changeCardEditing = useCallback((cardId: string, editing: boolean) => {
    setEditingCardId(previous => editing ? cardId : previous === cardId ? null : previous)
  }, [])
  const [titleInput, setTitleInput] = useState(list.title)
  const [renameError, setRenameError] = useState<string | null>(null)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [localMenuOpen, setLocalMenuOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 })
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const isMenuOpen = menuOpen ?? localMenuOpen
  const setMenuOpen = useCallback((open: boolean) => {
    if (onMenuOpenChange) onMenuOpenChange(open)
    else setLocalMenuOpen(open)
  }, [onMenuOpenChange])

  const isEditingEffective = isEditing && canUpdate
  const isDeleteModalOpenEffective = isDeleteModalOpen && canDelete

  const inputRef = useRef<HTMLInputElement>(null)
  const renameList = useBoardStore((state) => state.renameList)
  const deleteList = useBoardStore((state) => state.deleteList)

  useEffect(() => {
    if (isEditingEffective) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditingEffective])

  useEffect(() => {
    if (!isMenuOpen) return
    const button = menuButtonRef.current
    if (button) {
      const rect = button.getBoundingClientRect()
      setMenuPosition({ top: rect.bottom + 6, left: rect.right - 176 })
    }
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || button?.contains(target)) return
      setMenuOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMenuOpen(false)
        menuButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isMenuOpen, setMenuOpen])

  const handleStartEdit = () => {
    if (!canUpdate) return
    setTitleInput(list.title)
    setRenameError(null)
    setIsEditing(true)
  }

  const handleCancelEdit = () => {
    setTitleInput(list.title)
    setIsEditing(false)
  }

  const handleRenameSubmit = async () => {
    if (!canUpdate) {
      setTitleInput(list.title)
      setIsEditing(false)
      setRenameError(BOARD_ERROR_MESSAGES.FORBIDDEN)
      return
    }

    const trimmed = titleInput.trim()

    // Edge Case 4: Đổi tên thành chỉ khoảng trắng
    if (trimmed.length === 0) {
      setRenameError(LIST_ERROR_MESSAGES.RENAME_EMPTY)
      setTitleInput(list.title)
      setIsEditing(false)
      return
    }

    // Edge Case 5: Tên quá dài
    if (trimmed.length > LIST_NAME_MAX_LENGTH) {
      setRenameError(LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH))
      setTitleInput(list.title)
      setIsEditing(false)
      return
    }

    // Nếu không thay đổi
    if (trimmed === list.title) {
      setIsEditing(false)
      return
    }

    const result = await renameList(boardId, list.id, trimmed)

    if (result.success) {
      setIsEditing(false)
      setRenameError(null)
    } else {
      // Edge Case 6: Lỗi hệ thống khi đổi tên
      setRenameError(result.error || LIST_ERROR_MESSAGES.RENAME_SYSTEM_ERROR)
      setTitleInput(list.title)
      setIsEditing(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleRenameSubmit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      handleCancelEdit()
    }
  }

  const handleDeleteClick = () => {
    if (!canDelete) return
    setDeleteError(null)
    // Scenario 3: Nếu cột có thẻ thì hiển thị modal cảnh báo, nếu rỗng thì xóa ngay
    if (list.cards.length > 0) {
      setIsDeleteModalOpen(true)
    } else {
      void handleConfirmDelete(false)
    }
  }

  const handleConfirmDelete = async (confirmDeleteCards: boolean) => {
    if (!canDelete) {
      setIsDeleteModalOpen(false)
      return
    }
    if (isDeleting) return
    setIsDeleting(true)
    setDeleteError(null)
    try {
      const result = await deleteList(boardId, list.id, confirmDeleteCards)
      if (!result.success) {
        setDeleteError(result.error || 'Không thể xóa danh sách. Vui lòng thử lại.')
        return
      }
      setIsDeleteModalOpen(false)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Không thể xóa danh sách. Vui lòng thử lại.')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <>
      <section
        aria-labelledby={headingId}
        className="flex min-w-0 w-[272px] shrink-0 flex-col rounded-xl border p-2.5 max-h-[calc(100vh-210px)]"
        style={{
          backgroundColor: 'var(--clr-surface-column)',
          borderColor: 'var(--clr-border)',
        }}
      >
        <header className="mb-2 flex items-center justify-between gap-1.5 px-1.5 pt-1 shrink-0">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />

            {isEditingEffective ? (
              <div className="flex min-w-0 flex-1 items-center gap-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onBlur={handleRenameSubmit}
                  maxLength={60}
                  className="w-full rounded border px-1.5 py-0.5 text-sm font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  style={{
                    backgroundColor: 'var(--clr-surface-input)',
                    borderColor: 'var(--clr-border-input)',
                    color: 'var(--clr-text)',
                  }}
                  aria-label="Đổi tên danh sách"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleRenameSubmit()
                  }}
                  className="rounded p-1 hover:bg-[var(--clr-surface-hover)]"
                  style={{ color: 'var(--clr-success)' }}
                  title="Lưu"
                  aria-label="Lưu tên danh sách"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleCancelEdit()
                  }}
                  className="rounded p-1 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)]"
                  title="Hủy"
                  aria-label="Hủy đổi tên"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : canUpdate ? (
              <h2
                id={headingId}
                onClick={handleStartEdit}
                title="Nhấp để đổi tên danh sách"
                className="group flex min-w-0 cursor-pointer items-center gap-1.5 text-sm font-semibold leading-snug hover:text-indigo-300 [overflow-wrap:anywhere]"
                style={{ color: 'var(--clr-text)' }}
              >
                <span className="truncate">{list.title}</span>
                <span className="text-xs font-normal text-[var(--clr-text-muted)] shrink-0">
                  ({list.cards.length})
                </span>
              </h2>
            ) : (
              <h2
                id={headingId}
                className="flex min-w-0 items-center gap-1.5 text-sm font-semibold leading-snug [overflow-wrap:anywhere]"
                style={{ color: 'var(--clr-text)' }}
              >
                <span className="truncate">{list.title}</span>
                <span className="text-xs font-normal text-[var(--clr-text-muted)] shrink-0">
                  ({list.cards.length})
                </span>
              </h2>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(canUpdate || canDelete) && (
              <button
                ref={menuButtonRef}
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--clr-text-muted)] transition-colors hover:bg-[var(--clr-surface-hover)] hover:text-[var(--clr-text)]"
                aria-label={`Menu danh sách ${list.title}`}
                aria-expanded={isMenuOpen}
                onClick={() => setMenuOpen(!isMenuOpen)}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        {(renameError || deleteError) && (
          <div
            role="alert"
            className="mb-2 flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span className="truncate">{renameError || deleteError}</span>
            </div>
            <button
              type="button"
              onClick={() => { setRenameError(null); setDeleteError(null) }}
              className="ml-1 shrink-0 rounded p-0.5 text-rose-400 hover:text-rose-200"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto min-h-0 pr-0.5 my-1">
          <DroppableCardList
            boardId={boardId}
            list={list}
            canUpdateCard={canUpdateCard}
            isCardEditing={(cardId) => editingCardId === cardId && canUpdateCard}
            onCardEditChange={changeCardEditing}
          />
        </div>

        {canCreateCard && <div className="shrink-0 mt-1"><AddCardForm boardId={boardId} listId={list.id} /></div>}
      </section>

      {isMenuOpen && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Thao tác danh sách ${list.title}`}
          className="fixed z-[70] w-44 space-y-1 rounded-lg border p-1.5 shadow-xl"
          style={{
            top: menuPosition.top,
            left: Math.max(8, menuPosition.left),
            backgroundColor: 'var(--clr-surface-card)',
            borderColor: 'var(--clr-border)',
          }}
        >
          {canUpdate && <ArchiveButton boardId={boardId} kind="list" id={list.id} />}
          {canDelete && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setMenuOpen(false); handleDeleteClick() }}
              title="Xóa danh sách"
              aria-label={`Xóa danh sách ${list.title}`}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Xóa danh sách</span>
            </button>
          )}
        </div>,
        document.body,
      )}

      <DeleteListConfirmModal
        isOpen={isDeleteModalOpenEffective}
        listTitle={list.title}
        cardCount={list.cards.length}
        isDeleting={isDeleting}
        error={deleteError}
        onConfirm={() => handleConfirmDelete(list.cards.length > 0)}
        onClose={() => setIsDeleteModalOpen(false)}
      />
    </>
  )
}
