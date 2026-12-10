import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Filter } from 'lucide-react'
import { z } from 'zod'
import { isMockMode } from '../../../dataMode'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { assigneeApi } from '../assignees/assigneeApi'
import { labelApi } from '../labels/labelApi'
import { useBoardStore } from '../stores/useBoardStore'
import type { TableFilters as Filters } from './tableApi'

const names = { listId: 'List', assigneeId: 'Người được gán', labelId: 'Nhãn', dueDateFilter: 'Hạn chót' }
const dueOptions = [
  { id: 'overdue', name: 'Quá hạn' }, { id: 'upcoming', name: 'Sắp tới hạn' },
  { id: 'no_due_date', name: 'Chưa đặt hạn chót' }, { id: 'has_due_date', name: 'Đã có hạn chót' },
]
type Option = { id: string; name: string }
function options(items: Option[]) {
  return items.flatMap(item => isMockMode() ? [{ ...item, id: mockDueDateId(item.id) }]
    : z.uuid().safeParse(item.id).success ? [item] : [])
}

export function TableFilters({ boardId, value, onChange, prefixSlot }: {
  boardId: string; value: Filters; onChange: (filters: Filters) => void
  prefixSlot?: React.ReactNode
}) {
  const board = useBoardStore(state => state.getBoardById(boardId))
  const [members, setMembers] = useState<Option[]>([])
  const [memberStatus, setMemberStatus] = useState('idle')
  const [invalidMembers, setInvalidMembers] = useState(false)
  const fetching = useRef(false)
  const active = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  async function loadMembers() {
    if (fetching.current) return
    fetching.current = true
    setMemberStatus('loading')
    try {
      const result = await assigneeApi.members(boardId)
      if (!active.current) return
      const valid = options(result.map(member => ({ id: member.id, name: member.fullName })))
      setMembers(valid)
      setInvalidMembers(valid.length < result.length)
      setMemberStatus('loaded')
    } catch {
      if (active.current) setMemberStatus('error')
      fetching.current = false
    }
  }
  const lists = options((board?.lists ?? []).map(list => ({ id: list.id, name: list.title })))
  const [labelStatus, setLabelStatus] = useState('idle')
  const [filterOpen, setFilterOpen] = useState(false)
  const filterMenu = useRef<HTMLDivElement>(null)
  const fetchingLabels = useRef(false)
  async function loadLabels() {
    if (fetchingLabels.current || labelStatus === 'loaded') return
    fetchingLabels.current = true
    setLabelStatus('loading')
    try {
      const result = await labelApi.boardLabels(boardId)
      if (!active.current) return
      const latest = useBoardStore.getState().getBoardById(boardId)
      // A server read must never erase edits made locally while it was in flight.
      if (latest?.labelsUnsaved) {
        setLabelStatus('loaded')
        return
      }
      useBoardStore.setState(state => ({
        boards: state.boards.map(item => item.id === boardId && !item.labelsUnsaved ? {
          ...item,
          labels: result,
          labelsUnsaved: false,
        } : item),
      }))
      setLabelStatus('loaded')
    } catch {
      if (active.current) setLabelStatus('error')
    } finally {
      fetchingLabels.current = false
    }
  }

  useEffect(() => {
    if (!isMockMode() && board && !board.labelsUnsaved && !board.labels?.length && labelStatus === 'idle') void loadLabels()
  }, [boardId, board, labelStatus])

  useEffect(() => {
    if (!filterOpen) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !filterMenu.current?.contains(event.target)) setFilterOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFilterOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [filterOpen])

  const labels = options(board?.labels ?? [])
  const filterCount = (['listId', 'assigneeId', 'labelId', 'dueDateFilter'] as const).filter(key => Boolean(value[key])).length
  const sources: Record<keyof Filters, Option[]> = {
    listId: lists,
    assigneeId: [{ id: 'unassigned', name: 'Không có người được gán' }, ...members],
    labelId: [{ id: 'unlabeled', name: 'Không có nhãn' }, ...labels],
    dueDateFilter: dueOptions,
  }
  function change(key: keyof Filters, selected: string) {
    const next = { ...value }
    if (selected) Object.assign(next, { [key]: selected })
    else delete next[key]
    onChange(next)
  }
  return <div className="table-filters">
    <div className="table-toolbar">
      {prefixSlot}
      <div className="table-filter-menu" ref={filterMenu}>
        <button type="button" className="board-tool-button" aria-expanded={filterOpen} aria-haspopup="true" onClick={() => setFilterOpen(value => !value)}>
          <Filter size={15} aria-hidden="true" /> <span>Bộ lọc</span>{filterCount > 0 && <span className="board-tool-count" aria-label={`${filterCount} bộ lọc đang bật`}>{filterCount}</span>}<ChevronDown size={14} aria-hidden="true" />
        </button>
        {filterOpen && <div role="group" aria-label="Bộ lọc thẻ" className="board-tool-popover table-filter-controls">
          {(Object.keys(names) as (keyof Filters)[]).map(key => <label key={key}>
            <span>{names[key]}</span>
            <div className="table-select-wrapper">
              <select aria-label={`Lọc ${names[key]}`} value={value[key] ?? ''}
                onFocus={key === 'assigneeId' ? () => void loadMembers() : key === 'labelId' && labelStatus !== 'loaded' ? () => void loadLabels() : undefined}
                onChange={event => change(key, event.target.value)}>
                <option value="">Tất cả</option>
                {sources[key].map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
              <span className="table-select-arrow" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg></span>
            </div>
          </label>)}
        </div>}
      </div>
    </div>
    {memberStatus === 'loading' && <p role="status" className="sr-only">Đang tải thành viên Board…</p>}
    {invalidMembers && <p>Một số thành viên chưa có UUID hợp lệ để lọc trên máy chủ.</p>}
    {memberStatus === 'error' && <p role="alert">Không thể tải thành viên Board. <button type="button" onClick={() => void loadMembers()}>Tải lại thành viên</button></p>}
    {labelStatus === 'loading' && <p role="status" className="sr-only">Đang tải danh sách nhãn…</p>}
    {labelStatus === 'error' && <p role="alert">Không thể tải danh sách nhãn Board. <button type="button" onClick={() => void loadLabels()}>Tải lại nhãn</button></p>}
    {!board && <p>Chưa có nguồn danh sách List của Board.</p>}
    {board && lists.length < board.lists.length && <p>Một số List chưa có UUID hợp lệ để lọc trên máy chủ.</p>}
    {(!board?.labels || board.labelsUnsaved || labels.length < board.labels.length) && labelStatus !== 'loaded' && (
      <span className="ml-1 inline-flex align-middle text-[var(--clr-text-muted)]" title="Một số nhãn chưa sẵn sàng để dùng làm bộ lọc." aria-label="Thông tin về nguồn nhãn">
        ⓘ <span className="sr-only">Nhãn hiện chỉ có nguồn cục bộ, chưa có API danh sách nhãn Board đầy đủ. Chỉ nhãn có UUID hợp lệ mới dùng được để lọc.</span>
      </span>
    )}
    <div className="table-filter-chips" aria-label="Bộ lọc đang chọn">
      {(Object.keys(names) as (keyof Filters)[]).filter(key => value[key]).map(key => {
        const name = sources[key].find(option => option.id === value[key])?.name ?? value[key]
        return <span className="table-filter-chip" key={key}>{names[key]}: {name}
          <button type="button" aria-label={`Gỡ bộ lọc ${names[key]}: ${name}`} onClick={() => change(key, '')}>×</button>
        </span>
      })}
    </div>
  </div>
}
