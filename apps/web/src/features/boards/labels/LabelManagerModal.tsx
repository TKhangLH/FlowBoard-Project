import { useState } from 'react'
import { Modal } from '../../../shared/components/Modal'
import type { Board, BoardLabel } from '../types/board.types'
import { canEditLabels, labelData, LABEL_COLORS, LABELS_UNSAVED } from './labelData'
import { LabelBadge } from './LabelBadge'

export function LabelManagerModal({ board, onClose }: { board: Board; onClose: () => void }) {
  const editable = canEditLabels(board)
  const [editing, setEditing] = useState<BoardLabel | 'new' | null>(null)
  const [deleting, setDeleting] = useState<BoardLabel | null>(null)
  const [error, setError] = useState('')
  return <Modal title="Quản lý nhãn" onClose={onClose}>
    {board.labelsUnsaved && <p role="status" className="mb-3 text-sm">{LABELS_UNSAVED}</p>}
    {!editable && <p className="mb-3 text-sm">Bạn chỉ có quyền xem nhãn.</p>}
    <ul className="space-y-3" aria-label="Nhãn của Board">
      {(board.labels ?? []).map(label => <li key={label.id} className="flex flex-wrap items-center gap-2">
        <LabelBadge label={label} />
        {editable && <>
          <button type="button" className="label-button" aria-label={`Chỉnh sửa nhãn ${label.name}`} onClick={() => { setDeleting(null); setEditing(label); setError('') }}>Chỉnh sửa</button>
          <button type="button" className="label-button" aria-label={`Xóa nhãn ${label.name}`} onClick={() => { setEditing(null); setDeleting(label); setError('') }}>Xóa</button>
        </>}
      </li>)}
    </ul>
    {!board.labels?.length && <p className="my-3 text-sm">Board chưa có nhãn.</p>}
    {editable && !editing && !deleting && <button type="button" className="label-button mt-4" onClick={() => { setEditing('new'); setError('') }}>Tạo nhãn mới</button>}
    {editable && editing && <LabelForm key={editing === 'new' ? 'new' : editing.id} label={editing === 'new' ? undefined : editing}
      onCancel={() => { setEditing(null); setError('') }} onSave={input => {
        const result = labelData.save(board.id, input, editing === 'new' ? undefined : editing.id)
        if (result.success) { setEditing(null); setError('') }
        else setError(result.error)
      }} />}
    {editable && deleting && <div role="group" aria-label="Xác nhận xóa nhãn" className="mt-5 space-y-3">
      <p>Xóa nhãn “{deleting.name}” khỏi Board và mọi thẻ trong Board?</p>
      <button type="button" className="label-button mr-2" autoFocus onClick={() => { setDeleting(null); setError('') }}>Hủy</button>
      <button type="button" className="label-button" onClick={() => {
        const result = labelData.remove(board.id, deleting.id)
        if (result.success) { setDeleting(null); setError('') }
        else setError(result.error)
      }}>Xác nhận xóa</button>
    </div>}
    {error && <p role="alert" className="mt-3">{error}</p>}
  </Modal>
}

function LabelForm({ label, onSave, onCancel }: { label?: BoardLabel; onSave: (input: unknown) => void; onCancel: () => void }) {
  const [name, setName] = useState(label?.name ?? '')
  const [color, setColor] = useState(label?.color ?? 'red')
  return <form className="mt-5 space-y-4" noValidate onSubmit={event => { event.preventDefault(); onSave({ name, color }) }}>
    <label className="block">Tên nhãn<input className="label-input" value={name} autoFocus onChange={event => setName(event.target.value)} /></label>
    <label className="block">Màu nhãn<select className="label-input" value={color} onChange={event => setColor(event.target.value as BoardLabel['color'])}>
      {Object.entries(LABEL_COLORS).map(([value, entry]) => <option key={value} value={value}>{entry.name}</option>)}
    </select></label>
    <div className="flex gap-2"><button className="label-button" type="submit">Lưu</button><button className="label-button" type="button" onClick={onCancel}>Hủy</button></div>
  </form>
}
