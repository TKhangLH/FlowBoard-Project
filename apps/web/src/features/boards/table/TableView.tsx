import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { LabelBadge } from '../labels/LabelBadge'
import { useBoardStore } from '../stores/useBoardStore'
import { getTableCards, getTableSessionRevision, subscribeTableSession, type TableCard, type TableQuery, type TableSort } from './tableApi'
import { TableFilters } from './TableFilters'
import { TablePreferences } from './TablePreferences'
import type { HiddenColumn } from './tablePreferencesApi'
import './table.css'
import { GroupByMenu } from './GroupByMenu'
import { useListCatalog } from './useListCatalog'
import { useArchiveState } from '../archive/archiveStore'
import { CardDetailsContext } from '../labels/CardDetailsContext'
import { MemberAvatar } from '../assignees/AssigneeAvatars'
import { DueDateBadge } from '../due-date/DueDateBadge'
import { isOverdue } from '../due-date/dueDate'
import { getCompositeKey, useViewPreferenceStore } from '../stores/useViewPreferenceStore'
import { isCurrentSource, isFresh, useBoardViewCache } from '../boardViewCacheState'
import { ApiError } from '../../../api'
import '../board-controls.css'

export function TableView({ boardId }: { boardId: string }) {
  // Remount synchronously on Board change so even the first render has no old rows.
  const [remoteVersion, setRemoteVersion] = useState(0)
  useEffect(() => useViewPreferenceStore.subscribe((state, previous) => {
    const before = previous.preferences[getCompositeKey(boardId)]
    const next = state.preferences[getCompositeKey(boardId)]
    if (before !== next && next?.remoteVersion !== before?.remoteVersion) {
      setRemoteVersion(version => version + 1)
    }
  }), [boardId])
  const revision = useSyncExternalStore(subscribeTableSession, getTableSessionRevision)
  return <TableSession key={JSON.stringify([boardId, revision, remoteVersion])} boardId={boardId} />
}

function tableCacheKey(boardId: string, query: TableQuery) {
  return JSON.stringify([boardId, query.listId, query.assigneeId, query.labelId, query.dueDateFilter, query.groupBy,
    query.sortBy, query.sortBy ? query.sortDirection ?? 'asc' : null])
}

function TableSession({ boardId }: { boardId: string }) {
  const viewCache = useBoardViewCache()
  const cache = viewCache?.table
  const initialPref = useViewPreferenceStore.getState().getPreference(boardId)
  const [initialRows] = useState(() => cache?.read(tableCacheKey(boardId, initialPref.tableQuery)))
  const [cards, setCards] = useState<TableCard[]>(initialRows?.data.cards ?? [])
  const visibleCards = useRef(cards)
  const [nextOffset, setNextOffset] = useState<number | null>(initialRows ? initialRows.data.nextOffset : 0)
  const [loaded, setLoaded] = useState(!!initialRows)
  const [loading, setLoading] = useState(!initialRows)
  const [error, setError] = useState<'sort' | 'load' | null>(null)
  const [query, setQuery] = useState<TableQuery>(initialPref.tableQuery)
  const [successfulQuery, setSuccessfulQuery] = useState<TableQuery>(initialRows ? initialPref.tableQuery : {})
  // Keep requested controls separate from the query that produced the visible rows.
  const requestedQuery = useRef<TableQuery>(initialPref.tableQuery)
  const requestId = useRef(0)
  const retry = useRef({ offset: 0, query: {} as TableQuery, reason: 'load' as 'sort' | 'load' })
  const [hiddenColumns, setHiddenColumns] = useState<HiddenColumn[]>(() => viewCache?.columns.read(boardId)?.data ?? initialPref.hiddenColumns)
  const active = useRef(false)
  const inFlight = useRef(false)
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})
  const catalog = useListCatalog(boardId)
  const archiveRevision = useArchiveState(boardId).revision
  const grouped = successfulQuery.groupBy === 'list'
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
  const sourceLists = cache ? board?.lists : undefined
  const sourceLabels = cache ? board?.labels : undefined
  const previousSource = useRef({ lists: sourceLists, labels: sourceLabels, archiveRevision })
  const { openCard } = useContext(CardDetailsContext)

  // Resolve IDs against the board catalog when card labels have not synced yet.
  function resolveCardLabels(card: TableCard) {
    if (card.labels && card.labels.length > 0) {
      return card.labels.map(label => board?.labels?.find(current => current.id === label.id) ?? label)
    }
    if (!board || !board.labels || board.labels.length === 0) {
      return []
    }
    const localCard = board.lists?.flatMap(l => l.cards ?? []).find(c =>
      c.id === card.id || (isMockMode() && mockDueDateId(c.id) === card.id)
    )
    const labelIds = card.labelIds ?? localCard?.labelIds
    if (!labelIds?.length) {
      return []
    }
    return board.labels
      .filter(l => labelIds.includes(l.id))
      .map(l => ({ id: l.id, name: l.name, color: l.color }))
  }

  async function load(offset: number, selectedQuery = requestedQuery.current, reason: 'sort' | 'load' = 'load',
    { replace = false, restore = false } = {}) {
    if (inFlight.current && !replace) return
    // Query changes may overtake pagination; only the latest request can commit.
    const currentRequest = ++requestId.current
    retry.current = { offset, query: selectedQuery, reason }
    inFlight.current = true
    setError(null)
    const key = tableCacheKey(boardId, selectedQuery)
    const source = { lists: board?.lists, labels: board?.labels, archiveRevision }
    const cached = cache?.read(key)
    if (restore && cached) {
      commit(cached.data, selectedQuery)
      if (isFresh(cached) && isCurrentSource(cached.data, board, archiveRevision)) {
        inFlight.current = false
        setLoading(false)
        return
      }
    }
    setLoading(true)
    try {
      const page = await getTableCards(boardId, offset, selectedQuery)
      if (!active.current || currentRequest !== requestId.current) return
      const rows = offset === 0 ? page.cards : [...visibleCards.current]
      if (offset !== 0) {
        const ids = new Set(rows.map(card => card.id))
        for (const card of page.cards) {
          if (ids.has(card.id)) continue
          ids.add(card.id)
          rows.push(card)
        }
      }
      const result = { cards: rows, nextOffset: page.nextOffset }
      // Pagination extends the snapshot without extending the freshness of page one.
      const snapshot = offset === 0 ? undefined : cached
      cache?.write(key, { ...(snapshot?.data ?? source), ...result }, snapshot?.savedAt)
      commit(result, selectedQuery)
    } catch (error) {
      if (!active.current || currentRequest !== requestId.current) return
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        cache?.remove(key)
        visibleCards.current = []
        setCards([])
        setNextOffset(0)
        setLoaded(false)
        retry.current = { offset: 0, query: selectedQuery, reason }
      }
      setError(reason)
    } finally {
      if (currentRequest === requestId.current) {
        inFlight.current = false
        if (active.current) setLoading(false)
      }
    }
  }

  function commit(page: { cards: TableCard[]; nextOffset: number | null }, selectedQuery: TableQuery) {
    visibleCards.current = page.cards
    setCards(page.cards)
    setNextOffset(page.nextOffset)
    setLoaded(true)
    setSuccessfulQuery(selectedQuery)
  }

  function changeQuery(next: TableQuery, reason: 'sort' | 'load') {
    requestedQuery.current = next
    setQuery(next)
    useViewPreferenceStore.getState().setTableQuery(boardId, next)
    void load(0, next, reason, { replace: true, restore: true })
  }
  function renderCard(card: TableCard) {
    const displayLabels = resolveCardLabels(card)
    const done = ['done', 'hoàn thành'].includes(card.listTitle.trim().toLocaleLowerCase('vi'))
    const overdue = isOverdue(card.dueDate, done, Date.now())
    return <tr key={card.id} data-table-card-id={card.id} tabIndex={0} aria-label={`Mở thẻ ${card.title}`}
      className="table-card-row" onClick={() => openCard(card.id)} onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCard(card.id) }
      }}>
      <td><span className="table-card-title" title={card.title} tabIndex={0}>{card.title}</span></td>
      <td>{card.listTitle || '—'}</td>
      {!hiddenColumns.includes('assignees') && <td>{card.assignees.length ? <div className="flex flex-wrap items-center gap-2">{card.assignees.map(person => <span key={person.userId} className="inline-flex items-center gap-1.5"><MemberAvatar member={{ id: person.userId, fullName: person.fullName, email: '', avatarUrl: person.avatarUrl ?? null, initials: person.fullName.split(/\s+/).map(part => part[0]).join('').slice(-2).toUpperCase() }} /><span>{person.fullName}</span></span>)}</div> : '—'}</td>}
      {!hiddenColumns.includes('dueDate') && <td>{card.dueDate ? <DueDateBadge value={card.dueDate} overdue={overdue} isDone={done} /> : '—'}</td>}
      <td>{displayLabels.length ? <div className="table-labels">{displayLabels.map(label =>
        <LabelBadge key={label.id} label={label} />
      )}</div> : '—'}</td>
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
    const previous = previousSource.current
    const replace = previous.lists !== sourceLists || previous.labels !== sourceLabels || previous.archiveRevision !== archiveRevision
    previousSource.current = { lists: sourceLists, labels: sourceLabels, archiveRevision }
    active.current = true
    void load(0, requestedQuery.current, 'load', { replace, restore: true })
    return () => { active.current = false }
    // Re-read the current query after the board's shared data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archiveRevision, sourceLists, sourceLabels, cache])

  return <section aria-label="Table View" aria-busy={loading}>
    <div className="table-controls-toolbar">
    <TablePreferences
      boardId={boardId}
      onChange={(cols) => {
        setHiddenColumns(cols)
        useViewPreferenceStore.getState().setHiddenColumns(boardId, cols)
      }}
      onReset={() => {
        changeQuery({}, 'load')
      }}
    />
    <TableFilters
      boardId={boardId}
      value={query}
      prefixSlot={
        <GroupByMenu
          grouped={query.groupBy === 'list'}
          onChange={enabled => {
            const { groupBy: _groupBy, ...rest } = requestedQuery.current
            changeQuery(enabled ? { ...rest, groupBy: 'list' } : rest, 'load')
          }}
        />
      }
      onChange={filters => {
        const { sortBy, sortDirection, groupBy } = requestedQuery.current
        changeQuery({ ...filters, sortBy, sortDirection, groupBy }, 'load')
      }}
    />
    </div>
    {query.sortBy && <button type="button" className="label-button" onClick={() => {
      const { sortBy: _sortBy, sortDirection: _sortDirection, ...filters } = requestedQuery.current
      changeQuery(filters, 'sort')
    }}>Thứ tự Kanban</button>}
    {loading && (!loaded || !cache || query !== successfulQuery) && <p role="status" className="sr-only">Đang tải thẻ…</p>}
    {error && <p role="alert">{error === 'sort' ? 'Đã xảy ra lỗi trong quá trình sắp xếp. Vui lòng thử lại sau.' : 'Không thể tải danh sách thẻ. Vui lòng thử lại.'}</p>}
    {grouped && catalog.status === 'ready' && catalogMismatch && <p role="alert">Danh mục List không khớp các thẻ đã tải. Cần tải lại danh mục đầy đủ; đang hiển thị thẻ dạng phẳng.</p>}
    {showGroups && catalogReady && catalog.lists.length === 0 && <p role="status">Board này chưa có danh sách nào để gom nhóm</p>}
    {(!grouped || !catalogReady) && loaded && cards.length === 0 && !loading && !error && <p role="status">{
      filtered ? 'Không tìm thấy thẻ nào phù hợp với bộ lọc'
        : grouped ? 'Không tìm thấy thẻ nào phù hợp với truy vấn' : 'Không có thẻ nào để hiển thị'
    }</p>}
    {filtered && loaded && cards.length === 0 && !loading && <button type="button" className="label-button mb-3" onClick={() => {
      const { listId: _listId, assigneeId: _assigneeId, labelId: _labelId, dueDateFilter: _dueDateFilter, ...rest } = requestedQuery.current
      changeQuery(rest, 'load')
    }}>Xóa bộ lọc</button>}
    <div className="table-scroll" role="region" aria-label="Bảng thẻ, cuộn ngang để xem tất cả cột" tabIndex={0}>
      <table className="card-table">
        <caption className="sr-only">Danh sách thẻ của Board đang mở</caption>
        <thead><tr>{sortHeader('Tên thẻ', 'title')}<th scope="col">List</th>
          {!hiddenColumns.includes('assignees') && <th scope="col">Người được gán</th>}
          {!hiddenColumns.includes('dueDate') && sortHeader('Hạn chót', 'dueDate')}<th scope="col">Nhãn</th>
        </tr></thead>
        {showGroups ? [...groups.values()].map(({ list, cards: groupCards }) => <tbody key={list.id} aria-label={`Nhóm danh sách ${list.title}`}>
          <tr className="table-group-header-row">
            <th scope="rowgroup" colSpan={columnCount} className="table-group-header-cell">
              <button
                type="button"
                className="table-group-toggle"
                aria-expanded={!collapsedMap[list.id]}
                aria-label={`${collapsedMap[list.id] ? 'Mở rộng' : 'Thu gọn'} danh sách ${list.title}`}
                onClick={() => setCollapsedMap(previous => ({ ...previous, [list.id]: !previous[list.id] }))}
              >
                <span className={`table-group-icon ${collapsedMap[list.id] ? 'is-collapsed' : ''}`} aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
                <span className="table-group-title">{list.title}</span>
                <span className="table-group-count">{groupCards.length} {groupCards.length === 1 ? 'thẻ' : 'thẻ'}</span>
              </button>
            </th>
          </tr>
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
