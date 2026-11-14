import { useState } from 'react'
import type { ReactNode } from 'react'
import { Modal } from '../../../shared/components/Modal'
import type { Board, BoardCardItem } from '../types/board.types'
import { canEditLabels, labelData, labelsForCard, LABELS_UNSAVED } from '../labels/labelData'
import { LabelBadge } from '../labels/LabelBadge'
import { CardChecklists } from '../checklists/CardChecklists'
import { CardComments } from '../comments/CardComments'
import { CardDueDate } from '../due-date/CardDueDate'
import { CardActivityLog } from '../activity/CardActivityLog'
import { CardTitleEditor } from '../activity/CardTitleEditor'
import { CardAssignees } from '../assignees/CardAssignees'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { ArchiveButton, ArchiveStatus } from '../archive/ArchiveControls'
import { isMockMode } from '../../../dataMode'
import { labelApi } from '../labels/labelApi'
import { useBoardStore } from '../stores/useBoardStore'
export function CardDetailsModal({ board, card, onClose, children }: {
  board: Board; card: BoardCardItem; onClose: () => void; children?: ReactNode
}) {
  const editable = canEditLabels(board)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [activityRevision, setActivityRevision] = useState(0)
  const refreshActivities = () => setActivityRevision(value => value + 1)
  const assign = async (id: string, value: boolean) => {
    setError('')
    if (isMockMode()) {
      const result = labelData.assign(board.id, card.id, id, value)
      setError(result.success ? '' : result.error)
      return
    }
    try {
      if (value) await labelApi.assignLabel(card.id, id)
      else await labelApi.unassignLabel(card.id, id)
      useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id !== board.id ? item : {
        ...item,
        labelsUnsaved: false,
        lists: item.lists.map(list => ({ ...list, cards: list.cards.map(current => {
          if (current.id !== card.id) return current
          const ids = new Set(current.labelIds ?? [])
          if (value) ids.add(id)
          else ids.delete(id)
          return { ...current, labelIds: [...ids] }
        }) })),
      }) }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật nhãn thẻ. Vui lòng thử lại.')
    }
  }
  return <Modal title={`Chi tiết thẻ: ${card.title}`} onClose={onClose}>
    {canBoard(normalizeBoardRole(board.role), 'card:update') && <ArchiveButton boardId={board.id} kind="card" id={card.id} />}
    <ArchiveStatus boardId={board.id} />
    <CardTitleEditor board={board} card={card} onSaved={refreshActivities} />
    <section aria-label="Nhãn của thẻ" className="space-y-3">
      <h3 className="font-semibold">Nhãn</h3>
      {board.labelsUnsaved && <p role="status" className="text-sm">{LABELS_UNSAVED}</p>}
      <ul className="flex flex-wrap gap-2">
        {labelsForCard(board, card).map(label => <li key={label.id} className="flex items-center gap-1">
          <LabelBadge label={label} />
          {editable && <button type="button" className="label-button" aria-label={`Gỡ nhãn ${label.name}`} onClick={() => assign(label.id, false)}>×</button>}
        </li>)}
      </ul>
      {!labelsForCard(board, card).length && <p className="text-sm">Thẻ chưa có nhãn.</p>}
      {editable && <button type="button" className="label-button" aria-expanded={adding} onClick={() => setAdding(value => !value)}>Thêm nhãn</button>}
      {editable && adding && <fieldset className="space-y-2">
        <legend className="mb-2 text-sm">Chọn nhãn của Board</legend>
        {(board.labels ?? []).map(label => <label key={label.id} className="flex items-center gap-2">
          <input type="checkbox" aria-label={label.name} checked={card.labelIds?.includes(label.id) ?? false} onChange={event => assign(label.id, event.target.checked)} />
          <LabelBadge label={label} />
        </label>)}
        {!board.labels?.length && <p className="text-sm">Hãy tạo nhãn trong “Quản lý nhãn” của Board.</p>}
      </fieldset>}
      {error && <p role="alert">{error}</p>}
    </section>
    <CardAssignees key={`${board.id}:${card.id}`} board={board} card={card} />
    <CardChecklists board={board} card={card} />
    <CardDueDate board={board} card={card} onSaved={refreshActivities} />
    <CardComments board={board} card={card} />
    {children}
    <CardActivityLog key={activityRevision} cardId={card.id} />
  </Modal>
}
