import { useState } from 'react'
import { ArrowLeft, Shield } from 'lucide-react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'
import { KanbanColumn } from './KanbanColumn'
import { AddListForm } from './AddListForm'
import { PageHeading } from '../../../shared'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { BoardDragDrop } from '../dnd/BoardDragDrop'
import { boardMoveController } from '../dnd/storePort'
import { CardDetailModal } from './CardDetailModal'

export interface KanbanBoardProps {
  board: Board
  onBack: () => void
}

export function KanbanBoard({ board, onBack }: KanbanBoardProps) {
  const [selection, setSelection] = useState<{ boardId: string; cardId: string; trigger: HTMLButtonElement } | null>(null)
  const selectedCard = selection?.boardId === board.id
    ? board.lists.flatMap(list => list.cards).find(card => card.id === selection.cardId)
    : undefined
  // Forget a removed Card or a selection from another Board before committing UI.
  if (selection && !selectedCard) setSelection(null)
  const normalizedRole = normalizeBoardRole(board.role)
  const canCreateList = canBoard(normalizedRole, 'list:create')
  const canUpdateList = canBoard(normalizedRole, 'list:update')
  const canDeleteList = canBoard(normalizedRole, 'list:delete')
  const canCreateCard = canBoard(normalizedRole, 'card:create')
  const canUpdateCard = canBoard(normalizedRole, 'card:update')

  return (
    <>
    <BoardDragDrop board={board} controller={boardMoveController}>
    <div className="min-w-0">
      <header className="mb-5 flex min-w-0 flex-col items-start gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
          style={{
            color: 'var(--clr-text-muted)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--clr-surface-hover)'
            e.currentTarget.style.color = 'var(--clr-text)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
            e.currentTarget.style.color = 'var(--clr-text-muted)'
          }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Bảng công việc
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between w-full gap-3">
          <PageHeading
            title={board.name}
            description={`${board.lists.length} danh sách · ${countCards(board)} thẻ`}
          />

          {board.role && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-300 self-start sm:self-auto">
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{`Vai trò của bạn: ${board.role}`}</span>
            </div>
          )}
        </div>
      </header>

      <div
        role="region"
        aria-label={`Các danh sách của bảng ${board.name}`}
        className="grid grid-cols-1 items-start gap-4 pb-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        {board.lists.map((list, index) => (
          <KanbanColumn
            key={list.id}
            boardId={board.id}
            list={list}
            index={index}
            canUpdate={canUpdateList}
            canDelete={canDeleteList}
            canCreateCard={canCreateCard}
            canUpdateCard={canUpdateCard}
            onOpenCardDetail={(cardId, trigger) => setSelection({ boardId: board.id, cardId, trigger })}
          />
        ))}

        {canCreateList && <AddListForm boardId={board.id} />}
      </div>
    </div>
    </BoardDragDrop>
    {selectedCard && selection && (
      <CardDetailModal
        key={`${board.id}:${selectedCard.id}`}
        card={selectedCard}
        role={board.role}
        returnFocusTo={selection.trigger}
        onClose={() => setSelection(null)}
      />
    )}
    </>
  )
}
