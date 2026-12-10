import { useEffect, useRef, useState } from 'react'
import { Columns3 } from 'lucide-react'
import { getTablePreferences, putTablePreferences, type HiddenColumn } from './tablePreferencesApi'
import { useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { isFresh, useBoardViewCache } from '../boardViewCacheState'
import { ApiError } from '../../../api'

const columns: { id: HiddenColumn; label: string }[] = [
  { id: 'assignees', label: 'Người được gán' },
  { id: 'description', label: 'Mô tả' },
  { id: 'dueDate', label: 'Hạn chót' },
]

export function TablePreferences({ boardId, onChange, onReset }: {
  boardId: string; onChange: (hiddenColumns: HiddenColumn[]) => void; onReset?: () => void
}) {
  const cache = useBoardViewCache()?.columns
  const [cached] = useState(() => cache?.read(boardId))
  const [saved, setSaved] = useState<HiddenColumn[]>(cached?.data ?? [])
  const [draft, setDraft] = useState<HiddenColumn[]>([])
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(!!cached)
  const [loadError, setLoadError] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const active = useRef(false)
  const inFlight = useRef(false)
  const loading = useRef(false)
  const writeVersion = useRef(0)
  const root = useRef<HTMLDivElement>(null)

  async function load() {
    if (loading.current) return
    loading.current = true
    const version = writeVersion.current
    const before = cache?.read(boardId)
    setLoadError(false)
    try {
      const response = await getTablePreferences(boardId)
      if (!active.current || version !== writeVersion.current) return
      const latest = cache?.read(boardId)
      const hidden = latest && latest !== before ? latest.data : response
      if (hidden === response) cache?.write(boardId, hidden)
      setSaved(hidden)
      onChange(hidden)
      setReady(true)
    } catch (error) {
      if (!active.current || version !== writeVersion.current) return
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        cache?.remove(boardId)
        setReady(false)
      }
      setLoadError(true)
    } finally { loading.current = false }
  }

  useEffect(() => {
    active.current = true
    if (!isFresh(cached)) void load()
    return () => { active.current = false }
    // This component belongs to the keyed Board/account TableSession.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  async function apply() {
    if (inFlight.current || !ready) return
    inFlight.current = true
    writeVersion.current++
    setSaving(true)
    setSaveError(false)
    try {
      const hidden = await putTablePreferences(boardId, draft)
      cache?.write(boardId, hidden)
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

  async function reset() {
    if (inFlight.current || !ready) return
    inFlight.current = true
    writeVersion.current++
    useViewPreferenceStore.getState().resetPreference(boardId)
    setDraft([])
    setSaved([])
    onChange([])
    onReset?.()
    setOpen(false)
    try {
      const hidden = await putTablePreferences(boardId, [])
      cache?.write(boardId, hidden)
    } catch {
      cache?.remove(boardId)
    } finally {
      inFlight.current = false
    }
  }

  return <div className="table-preferences" ref={root}>
    <button type="button" className="board-tool-button" disabled={!ready || saving} aria-expanded={open} aria-haspopup="true"
      aria-label="Tùy chỉnh cột"
      onClick={() => { setDraft([...saved]); setSaveError(false); setValidationError(null); setOpen(!open) }}>
      <Columns3 size={15} aria-hidden="true" /> <span>Cột</span>
    </button>
    {!ready && !loadError && <p role="status" className="sr-only">Đang tải tùy chỉnh cột…</p>}
    {loadError && <p role="alert">Không thể tải tùy chỉnh cột. <button type="button" onClick={() => void load()}>Thử lại tùy chỉnh</button></p>}
    {open && <fieldset className="board-tool-popover table-preferences-panel" disabled={saving}>
      <legend>Các cột hiển thị</legend>
      <label
        onClick={() => {
          setValidationError('Phải có ít nhất một cột hiển thị trong Table View')
        }}
      >
        <input
          type="checkbox"
          checked
          disabled
        /> Tên thẻ <span className="text-xs text-[var(--clr-text-muted)]">Luôn hiển thị</span>
      </label>
      {validationError && <p role="alert" className="text-xs text-red-500 mt-1">{validationError}</p>}
      {columns.map(column => <label key={column.id}>
        <input type="checkbox" checked={!draft.includes(column.id)} onChange={event => {
          setDraft(previous => event.target.checked ? previous.filter(id => id !== column.id) : [...new Set([...previous, column.id])])
        }} /> {column.label}
      </label>)}
      <p>Mô tả chưa có dữ liệu trong Table View.</p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button type="button" className="board-tool-button" onClick={() => void reset()}>
          Đặt lại mặc định
        </button>
        <div className="flex gap-2">
          <button type="button" className="board-tool-button" onClick={() => { setOpen(false); setSaveError(false) }}>Hủy</button>
          <button type="button" className="board-tool-button board-tool-button--primary" disabled={saving} onClick={() => void apply()}>{saving ? 'Đang lưu…' : 'Áp dụng'}</button>
        </div>
      </div>
    </fieldset>}
    {saveError && <p role="alert">Không thể lưu tùy chỉnh. Vui lòng thử lại sau.</p>}
  </div>
}
