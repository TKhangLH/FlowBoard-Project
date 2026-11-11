import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatDueDate } from '../due-date/dueDate'
import { LABEL_COLORS } from '../labels/labelData'
import { useBoardStore } from '../stores/useBoardStore'
import { getTableCards, getTableSessionRevision, subscribeTableSession, type TableCard } from './tableApi'
import { TablePreferences } from './TablePreferences'
import type { HiddenColumn } from './tablePreferencesApi'
import './table.css'

export function TableView({ boardId }: { boardId: string }) {
  // Remount synchronously on Board change so even the first render has no old rows.
  const revision = useSyncExternalStore(subscribeTableSession, getTableSessionRevision)
  return <TableSession key={JSON.stringify([boardId, revision])} boardId={boardId} />
}

function TableSession({ boardId }: { boardId: string }) {
  const [cards, setCards] = useState<TableCard[]>([])
  const [nextOffset, setNextOffset] = useState<number | null>(0)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [hiddenColumns, setHiddenColumns] = useState<HiddenColumn[]>([])
  const active = useRef(false)
  const inFlight = useRef(false)

  const board = useBoardStore(state => state.getBoardById(boardId))

  // Helper to fallback to client-side local labels if server returns empty labels (e.g. before sync)
  function resolveCardLabels(card: TableCard) {
    if (card.labels && card.labels.length > 0) {
      return card.labels
    }
    if (!board || !board.labels || board.labels.length === 0) {
      return []
    }
    const localCard = board.lists?.flatMap(l => l.cards ?? []).find(c => c.id === card.id)
    if (!localCard || !localCard.labelIds || localCard.labelIds.length === 0) {
      return []
    }
    return board.labels
      .filter(l => localCard.labelIds?.includes(l.id))
      .map(l => ({ id: l.id, name: l.name, color: l.color }))
  }

  async function load(offset: number) {
    if (inFlight.current) return
    inFlight.current = true
    setLoading(true)
    setError(false)
    try {
      const page = await getTableCards(boardId, offset)
      if (!active.current) return
      setCards(previous => {
        const ids = new Set(previous.map(card => card.id))
        return [...previous, ...page.cards.filter(card => {
          if (ids.has(card.id)) return false
          ids.add(card.id)
          return true
        })]
      })
      setNextOffset(page.nextOffset)
      setLoaded(true)
    } catch {
      if (active.current) setError(true)
    } finally {
      inFlight.current = false
      if (active.current) setLoading(false)
    }
  }

  useEffect(() => {
    active.current = true
    void load(0)
    return () => { active.current = false }
    // boardId is fixed for this keyed session; retries use the saved API offset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <section aria-label="Table View" aria-busy={loading}>
    <TablePreferences boardId={boardId} onChange={setHiddenColumns} />
    {loading && <p role="status">Đang tải thẻ…</p>}
    {error && <p role="alert">Không thể tải danh sách thẻ. Vui lòng thử lại.</p>}
    {loaded && cards.length === 0 && !loading && !error && <p role="status">Không có thẻ nào để hiển thị</p>}
    <div className="table-scroll" role="region" aria-label="Bảng thẻ, cuộn ngang để xem tất cả cột" tabIndex={0}>
      <table className="card-table">
        <caption className="sr-only">Danh sách thẻ của Board đang mở</caption>
        <thead><tr>{['Tên thẻ', 'List', ...(!hiddenColumns.includes('assignees') ? ['Người được gán'] : []), ...(!hiddenColumns.includes('dueDate') ? ['Hạn chót'] : []), 'Nhãn'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{cards.map(card => {
          const displayLabels = resolveCardLabels(card)
          return <tr key={card.id} data-table-card-id={card.id}>
            <td><span className="table-card-title" title={card.title} tabIndex={0}>{card.title}</span></td>
            <td>{card.listTitle || '—'}</td>
            {!hiddenColumns.includes('assignees') && <td>{card.assignees.length ? card.assignees.map(person => person.fullName).join(', ') : '—'}</td>}
            {!hiddenColumns.includes('dueDate') && <td>{card.dueDate ? <time dateTime={card.dueDate}>{formatDueDate(card.dueDate)}</time> : '—'}</td>}
            <td>{displayLabels.length ? <div className="table-labels">{displayLabels.map(label => {
              const palette = Object.hasOwn(LABEL_COLORS, label.color) ? LABEL_COLORS[label.color as keyof typeof LABEL_COLORS] : null
              return <span key={label.id} className="table-label" data-label-color={label.color} title={`${label.name} (${label.color})`}
                style={{ backgroundColor: palette?.background ?? label.color, color: palette?.text ?? 'var(--clr-text)' }}>{label.name}</span>
            })}</div> : '—'}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    {nextOffset !== null && <button type="button" className="label-button mt-4" disabled={loading}
      onClick={() => void load(nextOffset)}>{error ? 'Thử lại' : 'Tải thêm'}</button>}
  </section>
}
