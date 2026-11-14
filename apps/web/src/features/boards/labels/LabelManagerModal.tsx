import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal } from '../../../shared/components/Modal'
import { isMockMode } from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board, BoardLabel } from '../types/board.types'
import { canEditLabels, labelData, LABEL_COLORS, LABELS_UNSAVED } from './labelData'
import { labelApi } from './labelApi'
import { LabelBadge } from './LabelBadge'
import '../board-controls.css'

export function LabelManagerModal({ board, onClose }: { board: Board; onClose: () => void }) {
  const editable = canEditLabels(board)
  const [editing, setEditing] = useState<BoardLabel | 'new' | null>(null)
  const [deleting, setDeleting] = useState<BoardLabel | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function saveLabel(input: unknown) {
    setSaving(true)
    setError('')
    try {
      if (isMockMode()) {
        const result = labelData.save(board.id, input, editing !== 'new' ? editing?.id : undefined)
        if (!result.success) { setError(result.error); return }
      } else {
        const label = editing === 'new'
          ? await labelApi.createLabel(board.id, input as { name: string; color: string })
          : await labelApi.updateLabel(board.id, editing!.id, input as { name: string; color: string })
        useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id !== board.id ? item : {
          ...item,
          labels: editing === 'new' ? [...(item.labels ?? []), label] : (item.labels ?? []).map(existing => existing.id === label.id ? label : existing),
          labelsUnsaved: false,
        }) }))
      }
      setEditing(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu nhãn. Vui lòng thử lại.')
    } finally {
      setSaving(false)
    }
  }

  async function removeLabel() {
    if (!deleting) return
    setSaving(true)
    setError('')
    try {
      if (isMockMode()) {
        const result = labelData.remove(board.id, deleting.id)
        if (!result.success) { setError(result.error); return }
      } else {
        await labelApi.deleteLabel(board.id, deleting.id)
        useBoardStore.setState(state => ({ boards: state.boards.map(item => item.id !== board.id ? item : {
          ...item,
          labels: (item.labels ?? []).filter(label => label.id !== deleting.id),
          lists: item.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card, labelIds: card.labelIds?.filter(id => id !== deleting.id) })) })),
          labelsUnsaved: false,
        }) }))
      }
      setDeleting(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xóa nhãn. Vui lòng thử lại.')
    } finally {
      setSaving(false)
    }
  }
  return <Modal title="Quản lý nhãn" onClose={onClose}>
    {board.labelsUnsaved && <p role="status" className="mb-3 text-sm">{LABELS_UNSAVED}</p>}
    {!editable && <p className="mb-3 text-sm">Bạn chỉ có quyền xem nhãn.</p>}
    <ul className="label-manager-list" aria-label="Nhãn của Board">
      {(board.labels ?? []).map(label => <li key={label.id} className="label-manager-row">
        <LabelBadge label={label} />
        {editable && <div className="label-manager-actions">
          <button type="button" className="label-manager-icon-button" title="Chỉnh sửa nhãn" aria-label={`Chỉnh sửa nhãn ${label.name}`} disabled={saving} onClick={() => { setDeleting(null); setEditing(label); setError('') }}><Pencil size={15} aria-hidden="true" /></button>
          <button type="button" className="label-manager-icon-button is-danger" title="Xóa nhãn" aria-label={`Xóa nhãn ${label.name}`} disabled={saving} onClick={() => { setEditing(null); setDeleting(label); setError('') }}><Trash2 size={15} aria-hidden="true" /></button>
        </div>}
      </li>)}
    </ul>
    {!board.labels?.length && <p className="my-3 text-sm">Board chưa có nhãn.</p>}
    {editable && !editing && !deleting && <button type="button" className="board-tool-button board-tool-button--primary mt-4" onClick={() => { setEditing('new'); setError('') }}><Plus size={15} aria-hidden="true" />Tạo nhãn mới</button>}
    {editable && editing && <LabelForm key={editing === 'new' ? 'new' : editing.id} label={editing === 'new' ? undefined : editing} saving={saving}
      onCancel={() => { setEditing(null); setError('') }} onSave={saveLabel} />}
    {editable && deleting && <div role="group" aria-label="Xác nhận xóa nhãn" className="mt-5 space-y-3">
      <p>Xóa nhãn “{deleting.name}” khỏi Board và mọi thẻ trong Board?</p>
      <div className="flex gap-2">
        <button type="button" className="board-tool-button" autoFocus disabled={saving} onClick={() => { setDeleting(null); setError('') }}>Hủy</button>
        <button type="button" className="board-tool-button board-tool-button--primary" disabled={saving} onClick={() => void removeLabel()}>{saving ? 'Đang xóa…' : 'Xóa nhãn'}</button>
      </div>
    </div>}
    {error && <p role="alert" className="mt-3">{error}</p>}
  </Modal>
}

function LabelForm({ label, onSave, onCancel, saving }: { label?: BoardLabel; onSave: (input: unknown) => void | Promise<void>; onCancel: () => void; saving: boolean }) {
  const [name, setName] = useState(label?.name ?? '')
  const [color, setColor] = useState(label?.color ?? 'red')
  return <form className="mt-5 space-y-4" noValidate onSubmit={event => { event.preventDefault(); void onSave({ name, color }) }}>
    <label className="block">Tên nhãn<input className="label-input" value={name} autoFocus disabled={saving} onChange={event => setName(event.target.value)} /></label>
    <label className="block">Màu nhãn<select className="label-input" value={color} disabled={saving} onChange={event => setColor(event.target.value as BoardLabel['color'])}>
      {Object.entries(LABEL_COLORS).map(([value, entry]) => <option key={value} value={value}>{entry.name}</option>)}
    </select></label>
    <div className="flex justify-end gap-2"><button className="board-tool-button" type="button" disabled={saving} onClick={onCancel}>Hủy</button><button className="board-tool-button board-tool-button--primary" type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu nhãn'}</button></div>
  </form>
}
