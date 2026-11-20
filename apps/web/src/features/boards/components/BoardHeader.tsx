import { ArrowLeft, Shield } from 'lucide-react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'
import { BoardArchiveMenu } from '../archive/ArchiveControls'
import { InviteMembersButton } from '../../invitations/InviteMembersModal'
import { formatRoleLabel } from '../../../shared'

export function BoardHeader({ board, onBack }: { board: Board; onBack: () => void }) {
  return <header className="sticky top-16 z-30 flex h-14 min-w-0 items-center gap-3 border-b px-4" style={{ background: 'var(--clr-surface-header)', borderColor: 'var(--clr-border)' }}>
    <button type="button" onClick={onBack} aria-label="Quay lại bảng công việc" className="rounded p-2 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
    </button>
    <div className="min-w-0 flex-1">
      <h1 className="truncate text-base font-semibold text-[var(--clr-text)]">{board.name}</h1>
      <p className="text-[11px] text-[var(--clr-text-muted)]">{board.lists.length} danh sách · {countCards(board)} thẻ</p>
    </div>
    {board.role && <span className="hidden items-center gap-1 rounded-full border px-2 py-1 text-xs sm:inline-flex" style={{ borderColor: 'var(--clr-accent-soft-border)', backgroundColor: 'var(--clr-accent-soft-bg)', color: 'var(--clr-accent-soft-text)' }}><Shield className="h-3.5 w-3.5" aria-hidden="true" />{formatRoleLabel(board.role)}</span>}
    <BoardArchiveMenu board={board} />
    <InviteMembersButton scope={{ type: 'board', id: board.id }} name={board.name} role={board.role} />
  </header>
}
