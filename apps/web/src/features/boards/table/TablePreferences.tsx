import { useEffect, useRef, useState } from 'react'
import { getTablePreferences, putTablePreferences, type HiddenColumn } from './tablePreferencesApi'

const columns: { id: HiddenColumn; label: string }[] = [
  { id: 'assignees', label: 'Người được gán' },
  { id: 'description', label: 'Mô tả' },
  { id: 'dueDate', label: 'Hạn chót' },
]

export function TablePreferences({ boardId, onChange }: {
  boardId: string; onChange: (hiddenColumns: HiddenColumn[]) => void
}) {
  const [saved, setSaved] = useState<HiddenColumn[]>([])
  const [draft, setDraft] = useState<HiddenColumn[]>([])
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [requiredError, setRequiredError] = useState(false)
  const active = useRef(false)
  const inFlight = useRef(false)
  const loading = useRef(false)

  async function load() {
    if (loading.current) return
    loading.current = true
    setLoadError(false)
    try {
      const hidden = await getTablePreferences(boardId)
      if (!active.current) return
      setSaved(hidden)
      onChange(hidden)
      setReady(true)
    } catch {
      if (active.current) setLoadError(true)
    } finally { loading.current = false }
  }

  useEffect(() => {
    active.current = true
    void load()
    return () => { active.current = false }
    // This component belongs to the keyed Board/account TableSession.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function apply() {
    if (inFlight.current || !ready) return
    inFlight.current = true
    setSaving(true)
    setSaveError(false)
    try {
      const hidden = await putTablePreferences(boardId, draft)
      if (!active.current) return
      setSaved(hidden)
      onChange(hidden)
      setOpen(false)
    } catch {
      if (active.current) setSaveError(true)
    } finally {
      inFlight.current = false
      if (active.current) setSaving(false)
    }
  }

  return <div className="table-preferences">
    <button type="button" className="label-button" disabled={!ready || saving} aria-expanded={open}
      onClick={() => { setDraft([...saved]); setSaveError(false); setRequiredError(false); setOpen(!open) }}>Tùy chỉnh cột</button>
    {!ready && !loadError && <p role="status">Đang tải tùy chỉnh cột…</p>}
    {loadError && <p role="alert">Không thể tải tùy chỉnh cột. <button type="button" onClick={() => void load()}>Thử lại tùy chỉnh</button></p>}
    {open && <fieldset disabled={saving}>
      <legend>Các cột hiển thị</legend>
      <label><input type="checkbox" checked onChange={() => setRequiredError(true)} /> Tên thẻ (luôn hiển thị)</label>
      {requiredError && <p role="alert">Phải có ít nhất một cột hiển thị trong Table View</p>}
      {columns.map(column => <label key={column.id}>
        <input type="checkbox" checked={!draft.includes(column.id)} onChange={event => {
          setDraft(previous => event.target.checked ? previous.filter(id => id !== column.id) : [...new Set([...previous, column.id])])
        }} /> {column.label}
      </label>)}
      <p>Mô tả chưa có dữ liệu trong Table View.</p>
      <button type="button" className="label-button" onClick={() => void apply()}>{saving ? 'Đang lưu…' : 'Áp dụng'}</button>
      <button type="button" className="label-button" onClick={() => { setOpen(false); setSaveError(false) }}>Hủy</button>
    </fieldset>}
    {saveError && <p role="alert">Không thể lưu tùy chỉnh. Vui lòng thử lại sau.</p>}
  </div>
}
