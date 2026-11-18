import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, Plus, Search } from 'lucide-react'
import type { Board, BoardCardItem, BoardLabel } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import { labelApi, labelColorEnum } from './labelApi'
import { LABEL_COLORS, LABELS_UNSAVED, canEditLabels, labelData, labelSchema, labelsForCard } from './labelData'
import { LabelBadge } from './LabelBadge'
import { Popover } from '../components/Popover'

function patchCardLabels(boardId: string, cardId: string, labelIds: string[] | undefined) {
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id !== boardId ? board : {
    ...board, lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => card.id === cardId
      ? { ...card, labelIds } : card) })),
  }) }))
}

function addBoardLabel(boardId: string, label: BoardLabel) {
  useBoardStore.setState(state => ({ boards: state.boards.map(board => board.id !== boardId ? board : {
    ...board, labels: [...(board.labels ?? []).filter(item => item.id !== label.id), label],
  }) }))
}

export function CardLabels({ board, card, open, onOpenChange, onError, compact = false }: {
  board: Board
  card: BoardCardItem
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onError?: (message: string) => void
  compact?: boolean
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const isOpen = open ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState<BoardLabel['color']>('gray')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  const editable = canEditLabels(board)
  const selectedLabels = labelsForCard(board, card)
  const labels = useMemo(() => board.labels ?? [], [board.labels])
  const filteredLabels = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('vi')
    return labels.filter(label => label.name.toLocaleLowerCase('vi').includes(term))
  }, [labels, query])

  async function toggle(label: BoardLabel, selected: boolean) {
    if (busy.current || !editable) return
    busy.current = true
    setPending(true)
    setError('')
    const previous = card.labelIds
    const currentIds = previous ?? []
    const next = selected
      ? [...new Set([...currentIds, label.id])]
      : currentIds.filter(id => id !== label.id)
    if (isMockMode()) {
      const result = labelData.assign(board.id, card.id, label.id, selected)
      if (!result.success) { setError(result.error); onError?.(result.error) }
    } else {
      patchCardLabels(board.id, card.id, next)
      try {
        if (selected) await labelApi.assignLabel(card.id, label.id)
        else await labelApi.unassignLabel(card.id, label.id)
      } catch (cause) {
        patchCardLabels(board.id, card.id, previous)
        const message = cause instanceof Error ? cause.message : 'Không thể cập nhật nhãn. Vui lòng thử lại.'
        setError(message)
        onError?.(message)
      }
    }
    busy.current = false
    setPending(false)
  }

  async function createLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !editable) return
    busy.current = true
    setPending(true)
    setError('')
    const name = newName.trim()
    const parsed = labelSchema.safeParse({ name, color: newColor })
    if (!parsed.success) {
      setError(parsed.error.issues[0].message)
      busy.current = false
      setPending(false)
      return
    }
    try {
      const result = isMockMode()
        ? (() => {
          const saved = labelData.save(board.id, parsed.data)
          if (!saved.success) throw new Error(saved.error)
          const created = useBoardStore.getState().getBoardById(board.id)?.labels?.at(-1)
          if (!created) throw new Error('Không thể tạo nhãn. Vui lòng thử lại.')
          return created
        })()
        : await labelApi.createLabel(board.id, parsed.data)
      if (!isMockMode()) addBoardLabel(board.id, result)
      setNewName('')
      setCreating(false)
      setQuery('')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Không thể tạo nhãn. Vui lòng thử lại.'
      setError(message)
      onError?.(message)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return <section aria-label="Nhãn" className="relative min-w-0 space-y-2">
    {!compact && <h3 className="text-xs font-medium text-[var(--clr-text-muted)]">Nhãn</h3>}
    <div className="flex min-h-8 flex-wrap items-center gap-2">
      {selectedLabels.map(label => <LabelBadge key={label.id} label={label} />)}
      {editable && <button ref={triggerRef} type="button" aria-label="Thêm nhãn" aria-expanded={isOpen}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--clr-surface-badge)] text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)]"
        onClick={() => setOpen(!isOpen)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>}
    </div>
    {board.labelsUnsaved && <p role="status" className="text-xs text-[var(--clr-text-muted)]">{LABELS_UNSAVED}</p>}
    {isOpen && editable && <Popover title="Nhãn" anchorRef={triggerRef} onClose={() => setOpen(false)}>
      <label className="mb-3 flex items-center gap-2 rounded-md border px-2 py-1.5" style={{ borderColor: 'var(--clr-border-subtle)' }}>
        <Search className="h-4 w-4 shrink-0 text-[var(--clr-text-muted)]" aria-hidden="true" />
        <input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Tìm nhãn..." aria-label="Tìm nhãn" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </label>
      <div className="max-h-56 space-y-1 overflow-y-auto" aria-busy={pending}>
        {filteredLabels.map(label => {
          const checked = card.labelIds?.includes(label.id) ?? false
          const color = LABEL_COLORS[label.color]
          return <label key={label.id} className="flex cursor-pointer items-center gap-2 rounded-md p-1.5 hover:bg-[var(--clr-surface-hover)]">
            <span className="h-7 min-w-0 flex-1 rounded px-2 py-1 text-sm font-medium [overflow-wrap:anywhere]"
              style={{ backgroundColor: color.background, color: color.text }}>{label.name}</span>
            <input type="checkbox" aria-label={label.name} disabled={pending} checked={checked}
              onChange={event => { void toggle(label, event.target.checked) }} />
            {checked && <Check className="h-4 w-4 text-[var(--clr-success)]" aria-hidden="true" />}
          </label>
        })}
        {!filteredLabels.length && <p className="px-2 py-3 text-sm text-[var(--clr-text-muted)]">Không tìm thấy nhãn.</p>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
      {!creating ? <button type="button" className="label-button mt-3 w-full"
        onClick={() => { setCreating(true); setError('') }}>Tạo nhãn mới</button>
        : <form className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: 'var(--clr-border-subtle)' }} onSubmit={event => { void createLabel(event) }}>
          <label className="block text-sm">Tên nhãn
            <input autoFocus value={newName} onChange={event => setNewName(event.target.value)} maxLength={50}
              className="label-input" required />
          </label>
          <label className="block text-sm">Màu nhãn
            <select className="label-input" value={newColor} onChange={event => {
              const parsed = labelColorEnum.safeParse(event.target.value)
              if (parsed.success) setNewColor(parsed.data)
            }}>
              {Object.entries(LABEL_COLORS).map(([color, value]) => <option key={color} value={color}>{value.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" className="label-button" disabled={pending}>Tạo</button>
            <button type="button" className="label-button" disabled={pending} onClick={() => setCreating(false)}>Hủy</button>
          </div>
        </form>}
    </Popover>}
  </section>
}
