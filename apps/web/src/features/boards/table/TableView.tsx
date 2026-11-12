import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { formatDueDate } from '../due-date/dueDate'
import { LABEL_COLORS } from '../labels/labelData'
import { useBoardStore } from '../stores/useBoardStore'
import { getTableCards, getTableSessionRevision, subscribeTableSession, type AssigneeGroup, type TableCard, type TableQuery, type TableSort } from './tableApi'
import { mergeAssigneeGroups } from './assigneeGroups'
import { subscribeAssigneeChanges } from '../assignees/assigneeChanges'
import { useAssigneeMutation } from './useAssigneeMutation'
import { TableFilters } from './TableFilters'
import { TablePreferences } from './TablePreferences'
import type { HiddenColumn } from './tablePreferencesApi'
import './table.css'
import { GroupByMenu } from './GroupByMenu'
import { useListCatalog } from './useListCatalog'

export function TableView({ boardId }: { boardId: string }) {
  // Remount synchronously on Board change so even the first render has no old rows.
  const revision = useSyncExternalStore(subscribeTableSession, getTableSessionRevision)
  return <TableSession key={JSON.stringify([boardId, revision])} boardId={boardId} />
}

function TableSession({ boardId }: { boardId: string }) {
  const [cards, setCards] = useState<TableCard[]>([])
  const [assigneeGroups, setAssigneeGroups] = useState<AssigneeGroup[]>([])
  const mutation = useAssigneeMutation(boardId)
  const [nextOffset, setNextOffset] = useState<number | null>(0)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<'sort' | 'load' | null>(null)
  const [query, setQuery] = useState<TableQuery>({})
  const [successfulQuery, setSuccessfulQuery] = useState<TableQuery>({})
  // Keep requested controls separate from the query that produced the visible rows.
  const requestedQuery = useRef<TableQuery>({})
  const requestId = useRef(0)
  const retry = useRef({ offset: 0, query: {} as TableQuery, reason: 'load' as 'sort' | 'load' })
  const [hiddenColumns, setHiddenColumns] = useState<HiddenColumn[]>([])
  const active = useRef(false)
  const inFlight = useRef(false)
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})
  const catalog = useListCatalog(boardId)
  const grouped = successfulQuery.groupBy === 'list'
  const groupedByAssignee = successfulQuery.groupBy === 'assignee'
  const catalogReady = catalog.status === 'ready'
  const groups = new Map<string, { list: { id: string; title: string }; cards: TableCard[] }>(
    catalog.lists.map(list => [list.id, { list, cards: [] }]),
  )
  for (const card of cards) {
    // Without an authoritative catalog, Map insertion order follows the BE response.
    // Rebuilding from accumulated pages merges List IDs without resetting collapse.
    if (!catalogReady && !groups.has(card.listId)) {
      groups.set(card.listId, { list: { id: card.listId, title: card.listTitle }, cards: [] })
    }
    groups.get(card.listId)?.cards.push(card)
  }
  const catalogMismatch = catalogReady && cards.some(card => !groups.has(card.listId))
  const showGroups = grouped && !catalogMismatch
  const filtered = Boolean(successfulQuery.listId || successfulQuery.assigneeId || successfulQuery.labelId || successfulQuery.dueDateFilter)
  const columnCount = 5 - hiddenColumns.length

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

  async function load(offset: number, selectedQuery = requestedQuery.current, reason: 'sort' | 'load' = 'load', replace = false) {
    if (inFlight.current && !replace) return
    // Query changes may overtake pagination; only the latest request can commit.
    const currentRequest = ++requestId.current
    retry.current = { offset, query: selectedQuery, reason }
    inFlight.current = true
    setLoading(true)
    setError(null)
    try {
      const page = await getTableCards(boardId, offset, selectedQuery)
      if (!active.current || currentRequest !== requestId.current) return
      setAssigneeGroups(previous => offset === 0 ? page.groups ?? [] : mergeAssigneeGroups(previous, page.groups ?? []))
      setCards(previous => {
        if (offset === 0) return page.cards
        const ids = new Set(previous.map(card => card.id))
        return [...previous, ...page.cards.filter(card => {
          if (ids.has(card.id)) return false
          ids.add(card.id)
          return true
        })]
      })
      setNextOffset(page.nextOffset)
      setLoaded(true)
      setSuccessfulQuery(selectedQuery)
    } catch {
      if (active.current && currentRequest === requestId.current) setError(reason)
    } finally {
      if (currentRequest === requestId.current) {
        inFlight.current = false
        if (active.current) setLoading(false)
      }
    }
  }

  function changeQuery(next: TableQuery, reason: 'sort' | 'load') {
    requestedQuery.current = next
    setQuery(next)
    void load(0, next, reason, true)
  }
  function renderCard(card: TableCard) {
    const displayLabels = resolveCardLabels(card)
    return <tr key={card.id} data-table-card-id={card.id}>
      <td><span className="table-card-title" title={card.title} tabIndex={0}>{card.title}</span></td>
      <td>{card.listTitle || '—'}</td>
      {!hiddenColumns.includes('assignees') && <td>{card.assignees.length ? card.assignees.map((person, index) => <span key={person.userId}>
        {person.fullName}{groupedByAssignee && mutation.canEdit && <button type="button" disabled={mutation.pending || loading}
          aria-label={`Bỏ gán ${person.fullName} khỏi ${card.title}`} onClick={() => void mutation.remove(card, person.userId)}> × </button>}
        {index < card.assignees.length - 1 ? ', ' : ''}
      </span>) : '—'}</td>}
      {!hiddenColumns.includes('dueDate') && <td>{card.dueDate ? <time dateTime={card.dueDate}>{formatDueDate(card.dueDate)}</time> : '—'}</td>}
      <td>{displayLabels.length ? <div className="table-labels">{displayLabels.map(label => {
        const palette = Object.hasOwn(LABEL_COLORS, label.color) ? LABEL_COLORS[label.color as keyof typeof LABEL_COLORS] : null
        return <span key={label.id} className="table-label" data-label-color={label.color} title={`${label.name} (${label.color})`}
          style={{ backgroundColor: palette?.background ?? label.color, color: palette?.text ?? 'var(--clr-text)' }}>{label.name}</span>
      })}</div> : '—'}</td>
    </tr>
  }
  function sort(sortBy: TableSort['sortBy']) {
    const previous = requestedQuery.current
    changeQuery({ ...previous, sortBy, sortDirection: previous.sortBy === sortBy && previous.sortDirection === 'asc' ? 'desc' : 'asc' }, 'sort')
  }
  function sortHeader(title: string, sortBy: TableSort['sortBy']) {
    const direction = successfulQuery.sortBy === sortBy ? successfulQuery.sortDirection : undefined
    return <th scope="col" aria-label={title} aria-sort={direction === 'asc' ? 'ascending' : direction === 'desc' ? 'descending' : 'none'}>
      <button type="button" className="table-sort" aria-label={sortBy === 'title' ? 'Tiêu đề thẻ' : title} onClick={() => sort(sortBy)}>
        {title}{direction && <span aria-hidden="true">{direction === 'asc' ? ' ↑' : ' ↓'}</span>}
      </button>
    </th>
  }

  useEffect(() => {
    active.current = true
    void load(0)
    const unsubscribe = subscribeAssigneeChanges(changedBoardId => {
      if (changedBoardId === boardId) void load(0, requestedQuery.current, 'load', true)
    })
    return () => { active.current = false; unsubscribe() }
    // boardId is fixed for this keyed session; retries use the saved API offset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <section aria-label="Table View" aria-busy={loading}>
    <TablePreferences boardId={boardId} onChange={setHiddenColumns} />
    <GroupByMenu value={query.groupBy ?? ''} onChange={mode => {
      const { groupBy: _groupBy, ...rest } = requestedQuery.current
      changeQuery(mode ? { ...rest, groupBy: mode } : rest, 'load')
    }} />
    <TableFilters boardId={boardId} value={query} onChange={filters => {
      const { sortBy, sortDirection, groupBy } = requestedQuery.current
      changeQuery({ ...filters, sortBy, sortDirection, groupBy }, 'load')
    }} />
    {query.sortBy && <button type="button" className="label-button" onClick={() => {
      const { sortBy: _sortBy, sortDirection: _sortDirection, ...filters } = requestedQuery.current
      changeQuery(filters, 'sort')
    }}>Thứ tự Kanban</button>}
    {loading && <p role="status">Đang tải thẻ…</p>}
    {mutation.error && <p role="alert">{mutation.error}</p>}
    {error && <p role="alert">{error === 'sort' ? 'Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau.' : 'Không thể tải danh sách thẻ. Vui lòng thử lại.'}</p>}
    {grouped && catalog.status === 'ready' && catalogMismatch && <p role="alert">Danh mục List không khớp các thẻ đã tải. Cần tải lại danh mục đầy đủ; đang hiển thị thẻ dạng phẳng.</p>}
    {showGroups && catalogReady && catalog.lists.length === 0 && <p role="status">Board này chưa có danh sách nào để gom nhóm</p>}
    {(!grouped || !catalogReady) && loaded && cards.length === 0 && !loading && !error && <p role="status">{
      filtered ? 'Không tìm thấy thẻ nào phù hợp với bộ lọc'
        : grouped ? 'Không tìm thấy thẻ nào phù hợp với truy vấn' : 'Không có thẻ nào để hiển thị'
    }</p>}
    <div className="table-scroll" role="region" aria-label="Bảng thẻ, cuộn ngang để xem tất cả cột" tabIndex={0}>
      <table className="card-table">
        <caption className="sr-only">Danh sách thẻ của Board đang mở</caption>
        <thead><tr>{sortHeader('Tên thẻ', 'title')}<th scope="col">List</th>
          {!hiddenColumns.includes('assignees') && <th scope="col">Người được gán</th>}
          {!hiddenColumns.includes('dueDate') && sortHeader('Hạn chót', 'dueDate')}<th scope="col">Nhãn</th>
        </tr></thead>
        {groupedByAssignee ? assigneeGroups.map(group => {
          const key = `assignee:${group.groupKey}`
          return <tbody key={group.groupKey} aria-label={`Nhóm người được gán ${group.title}`}>
            <tr><th scope="rowgroup" colSpan={columnCount}><button type="button" className="table-sort"
              aria-expanded={!collapsedMap[key]} aria-label={`${collapsedMap[key] ? 'Mở rộng' : 'Thu gọn'} nhóm ${group.title}`}
              onClick={() => setCollapsedMap(previous => ({ ...previous, [key]: !previous[key] }))}>{group.title}</button></th></tr>
            {!collapsedMap[key] && group.cards.map(renderCard)}
          </tbody>
        }) : showGroups ? [...groups.values()].map(({ list, cards: groupCards }) => <tbody key={list.id} aria-label={`Nhóm danh sách ${list.title}`}>
          <tr><th scope="rowgroup" colSpan={columnCount}>
            <button type="button" className="table-sort" aria-expanded={!collapsedMap[list.id]}
              aria-label={`${collapsedMap[list.id] ? 'Mở rộng' : 'Thu gọn'} danh sách ${list.title}`}
              onClick={() => setCollapsedMap(previous => ({ ...previous, [list.id]: !previous[list.id] }))}>
              {list.title}
            </button>
          </th></tr>
          {!collapsedMap[list.id] && (groupCards.length ? groupCards.map(renderCard) :
            <tr><td colSpan={columnCount}>{
                loaded && !loading && !error && nextOffset === null && query === successfulQuery
                  ? filtered ? 'Không có thẻ phù hợp với bộ lọc' : 'Không có thẻ'
                  : 'Chưa tải đủ thẻ của danh sách'
              }</td></tr>)}
        </tbody>) : <tbody>{cards.map(renderCard)}</tbody>}
      </table>
    </div>
    {(error || nextOffset !== null) && <button type="button" className="label-button mt-4" disabled={loading}
      onClick={() => error ? void load(retry.current.offset, retry.current.query, retry.current.reason) : void load(nextOffset!)}>{error ? 'Thử lại' : 'Tải thêm'}</button>}
  </section>
}
