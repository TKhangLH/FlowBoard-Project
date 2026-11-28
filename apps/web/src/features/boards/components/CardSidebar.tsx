import {
  Archive, ArrowRightLeft, CalendarDays, CheckSquare, Copy, Image, Paperclip, RotateCcw, Tag, Trash2, UserRound,
} from 'lucide-react'
import { useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useArchiveState, useArchiveStore } from '../archive/archiveStore'
import { boardMoveController } from '../dnd/storePort'
import { intentAt } from '../dnd/model'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board, BoardCardItem } from '../types/board.types'
import { Popover } from './Popover'

type SidebarSection = 'members' | 'labels' | 'dueDate' | 'checklists' | 'attachments' | 'cover'

function SidebarButton({ icon, children, onClick, disabled, title, ariaLabel, className = '', ref, expanded, hasPopup }: {
  icon: ReactNode; children: string; onClick?: () => void; disabled?: boolean; title?: string; ariaLabel?: string
  className?: string; ref?: Ref<HTMLButtonElement>
  expanded?: boolean; hasPopup?: 'dialog'
}) {
  return <button ref={ref} type="button" className={`flex h-8 w-full items-center gap-2 rounded-md bg-[var(--clr-surface-badge)] px-2 text-left text-sm hover:bg-[var(--clr-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    onClick={onClick} disabled={disabled} title={title} aria-label={ariaLabel ?? children} aria-expanded={expanded} aria-haspopup={hasPopup}>
    {icon}
    <span>{children}</span>
  </button>
}

export function CardSidebar({ board, card, archived, onFocusSection, onError, onMoved, coverAnchorRef, coverOpen }: {
  board: Board
  card: BoardCardItem
  archived: boolean
  onFocusSection: (section: SidebarSection) => void
  onError: (message: string) => void
  onMoved: () => void
  coverAnchorRef?: Ref<HTMLButtonElement>
  coverOpen?: boolean
}) {
  const state = useArchiveState(board.id)
  const canUpdate = canBoard(normalizeBoardRole(board.role), 'card:update')
  const iconClass = 'h-4 w-4 shrink-0'
  const moveAnchorRef = useRef<HTMLButtonElement>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  const [targetListId, setTargetListId] = useState('')
  const [targetPosition, setTargetPosition] = useState<'start' | 'end'>('end')
  const [moving, setMoving] = useState(false)
  const sourceList = board.lists.find(list => list.cards.some(item => item.id === card.id))

  const openMove = () => {
    if (!canUpdate) return
    const firstOtherList = board.lists.find(list => list.id !== sourceList?.id)
    setTargetListId(firstOtherList?.id ?? sourceList?.id ?? '')
    setTargetPosition('end')
    setMoveOpen(true)
  }

  const moveCard = async () => {
    const currentBoard = useBoardStore.getState().getBoardById(board.id)
    if (!currentBoard || !canBoard(normalizeBoardRole(currentBoard.role), 'card:update')) return
    const targetList = currentBoard.lists.find(list => list.id === targetListId)
    if (!targetList) {
      onError('Không tìm thấy danh sách đích.')
      return
    }
    const cards = targetList.cards.filter(item => item.id !== card.id)
    const intent = intentAt(currentBoard, card.id, targetListId, targetPosition === 'start' ? 0 : cards.length)
    if (!intent) {
      onError('Không thể xác định vị trí di chuyển của thẻ.')
      return
    }
    setMoving(true)
    try {
      await boardMoveController.open(board.id)
      const moved = await boardMoveController.move(intent)
      if (!moved) {
        onError(boardMoveController.getState(board.id).message || 'Không thể di chuyển thẻ. Vui lòng thử lại.')
        return
      }
      setMoveOpen(false)
      onMoved()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Không thể di chuyển thẻ. Vui lòng thử lại.')
    } finally {
      setMoving(false)
    }
  }

  return <aside className="w-full shrink-0 space-y-6 sm:w-[168px]" aria-label="Thao tác với thẻ">
    <section className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--clr-text-muted)]">Thêm vào thẻ</h3>
      <SidebarButton icon={<UserRound className={iconClass} aria-hidden="true" />} ariaLabel="Mở danh sách thành viên" onClick={() => onFocusSection('members')}>Thành viên</SidebarButton>
      <SidebarButton icon={<Tag className={iconClass} aria-hidden="true" />} onClick={() => onFocusSection('labels')}>Nhãn</SidebarButton>
      <SidebarButton icon={<CheckSquare className={iconClass} aria-hidden="true" />} onClick={() => onFocusSection('checklists')}>Checklist</SidebarButton>
      <SidebarButton icon={<CalendarDays className={iconClass} aria-hidden="true" />} ariaLabel="Mở ngày hết hạn" onClick={() => onFocusSection('dueDate')}>Ngày hết hạn</SidebarButton>
      <SidebarButton icon={<Paperclip className={iconClass} aria-hidden="true" />} onClick={() => onFocusSection('attachments')}>Đính kèm</SidebarButton>
      <SidebarButton ref={coverAnchorRef} expanded={coverOpen} hasPopup="dialog" icon={<Image className={iconClass} aria-hidden="true" />} onClick={() => onFocusSection('cover')}>Ảnh bìa</SidebarButton>
    </section>

    <section className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--clr-text-muted)]">Thao tác</h3>
      <div className="relative">
        <SidebarButton ref={moveAnchorRef} icon={<ArrowRightLeft className={iconClass} aria-hidden="true" />}
          disabled={!canUpdate || archived || moving} title={archived ? 'Sắp có' : undefined}
          ariaLabel="Di chuyển thẻ" onClick={openMove}>Di chuyển</SidebarButton>
        {moveOpen && canUpdate && <Popover title="Di chuyển thẻ" anchorRef={moveAnchorRef} align="end" onClose={() => setMoveOpen(false)}>
          <div className="space-y-3">
            <label className="block text-xs">
              Danh sách đích
              <select aria-label="Danh sách đích" className="label-input" value={targetListId} disabled={moving}
                onChange={event => setTargetListId(event.target.value)}>
                {board.lists.map(list => <option key={list.id} value={list.id}>{list.title}</option>)}
              </select>
            </label>
            <label className="block text-xs">
              Vị trí
              <select aria-label="Vị trí" className="label-input" value={targetPosition} disabled={moving}
                onChange={event => setTargetPosition(event.target.value as 'start' | 'end')}>
                <option value="start">Đầu danh sách</option>
                <option value="end">Cuối danh sách</option>
              </select>
            </label>
            <button type="button" className="label-button w-full" disabled={moving || !targetListId} onClick={() => void moveCard()}>
              {moving ? 'Đang di chuyển...' : 'Di chuyển thẻ'}
            </button>
          </div>
        </Popover>}
      </div>
      {/* TODO(BE): Cần API sao chép thẻ và quy tắc sao chép dữ liệu liên quan. */}
      <SidebarButton icon={<Copy className={iconClass} aria-hidden="true" />} disabled title="Sắp có">Sao chép</SidebarButton>
      {canUpdate && <SidebarButton
        icon={archived
          ? <RotateCcw className={iconClass} aria-hidden="true" />
          : <Archive className={iconClass} aria-hidden="true" />}
        disabled={state.pending || state.loading || state.needsRefresh}
        onClick={() => void useArchiveStore.getState().mutate(board.id, 'card', card.id, !archived)}
        ariaLabel={archived ? 'Gửi về bảng thẻ' : 'Lưu trữ thẻ'}
      >{archived ? 'Gửi về bảng' : 'Lưu trữ'}</SidebarButton>}
      {archived && <>
        {/* TODO(BE): Cần API xóa vĩnh viễn thẻ đã lưu trữ và xác nhận trước khi xóa. */}
        <SidebarButton icon={<Trash2 className={iconClass} aria-hidden="true" />} disabled title="Sắp có"
          className="text-rose-400">Xóa vĩnh viễn</SidebarButton>
      </>}
      {state.error && <div role="alert" className="space-y-2 text-xs text-red-400">
        <p>{state.error}</p>
        {(state.needsRefresh || state.error.includes('Không thể làm mới')) && !state.loading &&
          <button type="button" className="underline underline-offset-2" onClick={() => void useArchiveStore.getState().refresh(board.id)}>
            Thử lại bước đọc dữ liệu
          </button>}
      </div>}
    </section>
  </aside>
}
