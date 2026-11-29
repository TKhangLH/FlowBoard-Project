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
import { LABELS_UNSAVED } from '../labels/labelData'
import { syncBoardLabels } from '../labels/labelApi'
import { BoardViews } from '../table/BoardViews'
import { BoardHeader } from './BoardHeader'
import { useArchiveStore } from '../archive/archiveStore'
import { isMockMode } from '../../../dataMode'
import { readMockBoardCovers } from '../attachments/attachmentFixture'
import { attachmentSessionRevision } from '../attachments/attachmentSession'
import { useBoardStore } from '../stores/useBoardStore'
import { useBoardSocket } from '../hooks/useBoardSocket'
import { searchMockId } from '../../search/mock/searchFixture'
import { isFresh, useBoardViewCache } from '../boardViewCacheState'
import '../board-controls.css'

export interface KanbanBoardProps {
  board: Board
  onBack: () => void
}

export function KanbanBoard({ board, onBack }: KanbanBoardProps) {
  return <KanbanBoardSession key={board.id} board={board} onBack={onBack} />
}

function KanbanBoardSession({ board, onBack }: KanbanBoardProps) {
  useBoardSocket(board.id)

  useEffect(() => {
    if (!isMockMode()) { void useArchiveStore.getState().refresh(board.id, { ifStale: true }); return }
    const currentBoard = useBoardStore.getState().getBoardById(board.id)
    if (!currentBoard) return
    let active = true
    const revision = attachmentSessionRevision()
    const before = new Map(currentBoard.lists.flatMap(list => list.cards.map(card => [card.id, card.coverAttachment] as const)))
    void readMockBoardCovers([...before.keys()]).then(covers => {
      if (!active || !covers.size || revision !== attachmentSessionRevision()) return
      useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id === board.id ? {
        ...item, lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => covers.has(card.id) && card.coverAttachment === before.get(card.id) ? { ...card, coverAttachment: covers.get(card.id) } : card) })),
      } : item) }))
    }).catch(() => { /* Detail displays a recoverable fixture error on open. */ })
    return () => { active = false }
  }, [board.id])
  const [labelSyncError, setLabelSyncError] = useState('')
  const [labelSyncAttempt, setLabelSyncAttempt] = useState(0)
  const labelCache = useBoardViewCache()?.labels
  const boardId = board.id
  useEffect(() => {
    if (isMockMode()) return
    if (!labelSyncAttempt && isFresh(labelCache?.read(boardId)) && useBoardStore.getState().getBoardById(boardId)?.labels) return
    let active = true
    void syncBoardLabels(boardId).then(() => {
      if (active) labelCache?.write(boardId, true)
    }).catch(() => {
      if (active) setLabelSyncError('Không thể đồng bộ danh sách nhãn. Hãy thử tải lại.')
    })
    return () => { active = false }
  }, [boardId, labelSyncAttempt, labelCache])
  const [selectedCardId, setSelectedCardId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('cardId')
    }
    return null
  })

  useEffect(() => {
    const handleUrlChange = () => {
      const cardIdFromUrl = new URLSearchParams(window.location.search).get('cardId')
      setSelectedCardId(cardIdFromUrl)
    }
    window.addEventListener('popstate', handleUrlChange)
    return () => window.removeEventListener('popstate', handleUrlChange)
  }, [])
  const [managingLabels, setManagingLabels] = useState(false)
  const [openMenuListId, setOpenMenuListId] = useState<string | null>(null)
  const selectedCard = board.lists.filter(list => !list.isArchived).flatMap(list => list.cards)
    .find(card => !card.isArchived && (card.id === selectedCardId || (isMockMode() && searchMockId(card.id) === selectedCardId)))
  const closeCard = () => {
    setSelectedCardId(null)
    const url = new URL(window.location.href)
    if (url.searchParams.has('cardId')) {
      url.searchParams.delete('cardId')
      window.history.replaceState(null, '', `${url.pathname}${url.search}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }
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
      <BoardHeader board={board} onBack={onBack} />
      <BoardViews boardId={board.id} avatarsFromCatalog>
      <div className="mb-4 flex flex-wrap items-center gap-3 py-2">
        <button type="button" className="board-tool-button" onClick={() => setManagingLabels(true)}>
          <Tags size={15} aria-hidden="true" /><span>Quản lý nhãn</span>
          {!!board.labels?.length && <span className="board-tool-count">{board.labels.length}</span>}
        </button>
        {labelSyncError && <p role="alert" className="text-xs text-red-400">{labelSyncError} <button type="button" className="underline" onClick={() => { setLabelSyncError(''); setLabelSyncAttempt(value => value + 1) }}>Tải lại nhãn</button></p>}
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
            menuOpen={openMenuListId === list.id}
            onMenuOpenChange={(open) => setOpenMenuListId(open ? list.id : null)}
          />
        ))}

        {canCreateList && <AddListForm boardId={board.id} />}
      </div>
      </BoardViews>
    </div>
    </BoardDragDrop>
    {managingLabels && <LabelManagerModal key={board.id} board={board} onClose={() => setManagingLabels(false)} />}
    {selectedCard && <CardDetailsModal key={`${board.id}:${selectedCard.id}`} board={board} card={selectedCard} onClose={closeCard} />}
    </CardDetailsContext.Provider>
  )
}
