import { useEffect, useState } from 'react'
import { Tags } from 'lucide-react'
import type { Board } from '../types/board.types'
import { KanbanColumn } from './KanbanColumn'
import { AddListForm } from './AddListForm'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { BoardDragDrop } from '../dnd/BoardDragDrop'
import { boardMoveController } from '../dnd/storePort'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { LabelManagerModal } from '../labels/LabelManagerModal'
import { CardDetailsModal } from './CardDetailsModal'
import { CardDetailModal } from './CardDetailModal'
import { LABELS_UNSAVED } from '../labels/labelData'
import { BoardViews } from '../table/BoardViews'
import { BoardHeader } from './BoardHeader'
import { useArchiveStore } from '../archive/archiveStore'
import { isMockMode } from '../../../dataMode'
import '../board-controls.css'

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
  const [markdownSelection, setMarkdownSelection] = useState<{ cardId: string; trigger: HTMLButtonElement } | null>(null)
  const [managingLabels, setManagingLabels] = useState(false)
  const selectedCard = board.lists.flatMap(list => list.cards).find(card => card.id === selectedCardId)
  const markdownCard = board.lists.flatMap(list => list.cards).find(card => card.id === markdownSelection?.cardId)
  if (markdownSelection && !markdownCard) setMarkdownSelection(null)
  const normalizedRole = normalizeBoardRole(board.role)
  const canCreateList = canBoard(normalizedRole, 'list:create')
  const canUpdateList = canBoard(normalizedRole, 'list:update')
  const canDeleteList = canBoard(normalizedRole, 'list:delete')
  const canCreateCard = canBoard(normalizedRole, 'card:create')
  const canUpdateCard = canBoard(normalizedRole, 'card:update')

  return (
    <CardDetailsContext.Provider value={{ board, openCard: cardId => { setMarkdownSelection(null); setSelectedCardId(cardId) } }}>
    <BoardDragDrop board={board} controller={boardMoveController}>
    <div className="min-w-0">
      <BoardHeader board={board} onBack={onBack} />
      <BoardViews boardId={board.id}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" className="board-tool-button" onClick={() => setManagingLabels(true)}>
          <Tags size={15} aria-hidden="true" /><span>Quản lý nhãn</span>
          {!!board.labels?.length && <span className="board-tool-count">{board.labels.length}</span>}
        </button>
        {board.labelsUnsaved && <p role="status" className="text-xs">{LABELS_UNSAVED}</p>}
      </div>

      <div
        role="region"
        aria-label={`Các danh sách của bảng ${board.name}`}
        className="flex items-start gap-3 overflow-x-auto pb-6"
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
            onOpenCardDetail={(cardId, trigger) => { setSelectedCardId(null); setMarkdownSelection({ cardId, trigger }) }}
          />
        ))}

        {canCreateList && <AddListForm boardId={board.id} />}
      </div>
      </BoardViews>
    </div>
    </BoardDragDrop>
    {managingLabels && <LabelManagerModal key={board.id} board={board} onClose={() => setManagingLabels(false)} />}
    {selectedCard && <CardDetailsModal key={`${board.id}:${selectedCard.id}`} board={board} card={selectedCard} onClose={() => setSelectedCardId(null)} />}
    {markdownCard && markdownSelection && <CardDetailModal key={`${board.id}:${markdownCard.id}`} card={markdownCard}
      role={board.role} returnFocusTo={markdownSelection.trigger} onClose={() => setMarkdownSelection(null)} />}
    </CardDetailsContext.Provider>
  )
}
