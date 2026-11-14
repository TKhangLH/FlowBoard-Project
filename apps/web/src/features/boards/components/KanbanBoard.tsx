import { ArrowLeft, Shield } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Board } from '../types/board.types'
import { countCards } from '../utils/boardStats'
import { KanbanColumn } from './KanbanColumn'
import { AddListForm } from './AddListForm'
import { PageHeading } from '../../../shared'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { BoardDragDrop } from '../dnd/BoardDragDrop'
import { boardMoveController } from '../dnd/storePort'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelManagerModal } from '../labels/LabelManagerModal'
import { CardDetailsModal } from './CardDetailsModal'
import { LABELS_UNSAVED } from '../labels/labelData'
import { BoardViews } from '../table/BoardViews'
import { ArchiveStatus, BoardArchiveMenu } from '../archive/ArchiveControls'
import { useArchiveStore } from '../archive/archiveStore'
import { isMockMode } from '../../../dataMode'

export interface KanbanBoardProps {
  board: Board
  onBack: () => void
}

export function KanbanBoard({ board, onBack }: KanbanBoardProps) {
  return <KanbanBoardSession key={board.id} board={board} onBack={onBack} />
}

function KanbanBoardSession({ board, onBack }: KanbanBoardProps) {
  useEffect(() => {
    if (!isMockMode()) void useArchiveStore.getState().refresh(board.id)
  }, [board.id])
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  const [managingLabels, setManagingLabels] = useState(false)
  const selectedCard = board.lists.flatMap(list => list.cards).find(card => card.id === selectedCardId)
  const normalizedRole = normalizeBoardRole(board.role)
  const canCreateList = canBoard(normalizedRole, 'list:create')
  const canUpdateList = canBoard(normalizedRole, 'list:update')
  const canDeleteList = canBoard(normalizedRole, 'list:delete')
  const canCreateCard = canBoard(normalizedRole, 'card:create')
  const canUpdateCard = canBoard(normalizedRole, 'card:update')

  return (
    <CardDetailsContext.Provider value={{ board, openCard: setSelectedCardId }}>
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

      <BoardArchiveMenu board={board} />
      <ArchiveStatus boardId={board.id} showLoading={false} />
      <BoardViews boardId={board.id}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" className="label-button" onClick={() => setManagingLabels(true)}>Quản lý nhãn</button>
        {board.labelsUnsaved && <p role="status" className="text-xs">{LABELS_UNSAVED}</p>}
      </div>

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
          />
        ))}

        {canCreateList && <AddListForm boardId={board.id} />}
      </div>
      </BoardViews>
    </div>
    </BoardDragDrop>
    {managingLabels && <LabelManagerModal key={board.id} board={board} onClose={() => setManagingLabels(false)} />}
    {selectedCard && <CardDetailsModal key={`${board.id}:${selectedCard.id}`} board={board} card={selectedCard} onClose={() => setSelectedCardId(null)} />}
    </CardDetailsContext.Provider>
  )
}
