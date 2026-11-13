import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { getTableCards, getTableSessionRevision, subscribeTableSession, type AssigneeGroup, type TableCard } from './tableApi'
import { subscribeAssigneeChanges } from '../assignees/assigneeChanges'
import { mergeAssigneeGroups } from './assigneeGroups'
import { useAssigneeMutation } from './useAssigneeMutation'
import { GroupByMenu } from './GroupByMenu'

type CollapseProps = { collapsed: Record<string, boolean>; onCollapse: (key: string) => void }
export function AssigneeGroupedView(props: { boardId: string; layout: 'list' | 'kanban' } & CollapseProps) {
  const revision = useSyncExternalStore(subscribeTableSession, getTableSessionRevision)
  return <AssigneeSession key={JSON.stringify([props.boardId, revision])} {...props} />
}

function AssigneeSession({ boardId, layout, collapsed, onCollapse }: {
  boardId: string; layout: 'list' | 'kanban'
} & CollapseProps) {
  const [groups, setGroups] = useState<AssigneeGroup[]>([])
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const request = useRef(0)
  const active = useRef(false)
  const busy = useRef(false)
  const retryOffset = useRef(0)
  const dragged = useRef<{ card: TableCard; source: string | null } | null>(null)
  const mutation = useAssigneeMutation(boardId)

  async function load(offset: number, replace = false) {
    if (busy.current && !replace) return
    busy.current = true
    const current = ++request.current
    retryOffset.current = offset
    setLoading(true)
    setError(false)
    try {
      const page = await getTableCards(boardId, offset, { groupBy: 'assignee' })
      if (!active.current || current !== request.current) return
      setGroups(previous => mergeAssigneeGroups(offset === 0 ? [] : previous, page.groups!))
      setNextOffset(page.nextOffset)
    } catch {
      if (active.current && current === request.current) setError(true)
    } finally {
      if (current === request.current) {
        busy.current = false
        if (active.current) setLoading(false)
      }
    }
  }
  useEffect(() => {
    active.current = true
    void load(0)
    const unsubscribe = subscribeAssigneeChanges(changedBoardId => {
      if (changedBoardId === boardId) void load(0, true)
    })
    return () => { active.current = false; unsubscribe() }
    // boardId is fixed for this keyed session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <section aria-label={`Gom nhóm thành viên ${layout}`} aria-busy={loading}>
    {loading && <p role="status">Đang tải thẻ…</p>}
    {error && <p role="alert">Không thể tải nhóm người phụ trách. Vui lòng thử lại.</p>}
    {mutation.error && <p role="alert">{mutation.error}</p>}
    {!loading && !error && groups.length === 0 && <p role="status">Không có thẻ nào để hiển thị</p>}
    <div className={layout === 'kanban' ? 'grid grid-cols-1 items-start gap-4 md:grid-cols-2 lg:grid-cols-3' : 'flex flex-col gap-4'}>
      {groups.map(group => {
        const key = `assignee:${group.groupKey}`
        const isCollapsed = collapsed[key] ?? collapsed['assignee:*'] ?? false
        return <section key={group.groupKey} aria-label={`Nhóm người được gán ${group.title}`}
          className="rounded-lg border border-[var(--clr-border)] p-3"
          onDragOver={event => { if (mutation.canEdit && !mutation.pending && !loading) event.preventDefault() }}
          onDrop={event => {
            event.preventDefault()
            event.stopPropagation()
            const item = dragged.current
            dragged.current = null
            if (item && !loading) void mutation.move(item.card, item.source, group.assigneeId)
          }}>
          <button type="button" className="table-sort" aria-expanded={!isCollapsed}
            aria-label={`${isCollapsed ? 'Mở rộng' : 'Thu gọn'} nhóm ${group.title}`}
            onClick={() => onCollapse(key)}>{group.title}</button>
          {!isCollapsed && <ul aria-label={`Thẻ của ${group.title}`}>
            {group.cards.map(card => <li key={card.id} data-assignee-card-id={card.id}
              draggable={mutation.canEdit && !mutation.pending && !loading}
              onDragStart={event => {
                event.stopPropagation()
                dragged.current = { card, source: group.assigneeId }
                event.dataTransfer?.setData('text/plain', card.id)
              }} onDragEnd={() => { dragged.current = null }} className="my-2 rounded border border-[var(--clr-border)] p-3">
              <p>{card.title}</p><p className="text-xs">{card.listTitle}</p>
              {card.assignees.map(person => <span key={person.userId}>{person.fullName}{' '}
                {mutation.canEdit && <button type="button" disabled={mutation.pending || loading}
                  aria-label={`Bỏ gán ${person.fullName} khỏi ${card.title}`}
                  onClick={() => void mutation.remove(card, person.userId)}>×</button>}
              </span>)}
              {mutation.canEdit && <label className="block text-xs">Chuyển nhóm{' '}
                <select aria-label={`Chuyển ${card.title} từ ${group.title}`} value={group.groupKey}
                  disabled={mutation.pending || loading} onChange={event => {
                    const target = groups.find(item => item.groupKey === event.target.value)
                    if (target) void mutation.move(card, group.assigneeId, target.assigneeId)
                  }}>
                  {groups.map(target => <option key={target.groupKey} value={target.groupKey}>{target.title}</option>)}
                </select>
              </label>}
            </li>)}
          </ul>}
        </section>
      })}
    </div>
    {(error || nextOffset !== null) && <button type="button" className="label-button" disabled={loading || mutation.pending}
      onClick={() => void load(error ? retryOffset.current : nextOffset!)}>{error ? 'Thử lại' : 'Tải thêm'}</button>}
  </section>
}

export function GroupableKanban({ boardId, children }: { boardId: string; children: ReactNode }) {
  const [mode, setMode] = useState<'list' | 'assignee'>('list')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  return <>
    <GroupByMenu value={mode} allowFlat={false} onChange={value => setMode(value === 'assignee' ? 'assignee' : 'list')} />
    {mode === 'list' ? children : <AssigneeGroupedView boardId={boardId} layout="kanban" collapsed={collapsed}
      onCollapse={key => setCollapsed(previous => ({ ...previous, [key]: !previous[key] }))} />}
  </>
}
