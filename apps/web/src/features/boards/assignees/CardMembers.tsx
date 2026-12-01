import { wsService } from '../../../shared/services/websocket'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Plus, Search } from 'lucide-react'
import type { AssignableMember, Board, BoardCardItem } from '../types/board.types'
import { Popover } from '../components/Popover'
import { assigneeApi, assigneeSessionRevision } from './assigneeApi'
import { canAssignMembers, StaleAssigneeMutationError, toggleAssignee } from './assigneeData'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { AssigneeAvatars, MemberAvatar } from './AssigneeAvatars'

type CardMembersProps = {
  board: Board
  card: BoardCardItem
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onError?: (message: string) => void
  compact?: boolean
}

export function CardMembers(props: CardMembersProps) {
  const session = useSyncExternalStore(useAuthStore.subscribe, assigneeSessionRevision, assigneeSessionRevision)
  return <CardMembersContent key={JSON.stringify([props.board.id, props.card.id, props.board.role, session])} {...props} />
}

function CardMembersContent({ board, card, open, onOpenChange, onError, compact = false }: CardMembersProps) {
  const [localOpen, setLocalOpen] = useState(false)
  const isOpen = open ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const [members, setMembers] = useState<AssignableMember[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loadingError, setLoadingError] = useState('')
  const [mutationError, setMutationError] = useState('')
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)
  const operation = useRef<AbortController | null>(null)
  const editable = canAssignMembers(board)

  useLayoutEffect(() => () => { operation.current?.abort() }, [])

  useEffect(() => {
    if (!isOpen || !editable) return
    let current = true
    assigneeApi.members(board.id).then(result => {
      if (current) { setMembers(result); setLoaded(true); setLoadingError('') }
    }).catch(() => {
      if (current) { setLoaded(true); setLoadingError('Không thể tải thành viên. Vui lòng thử lại.') }
    })
    return () => { current = false }
  }, [board.id, editable, isOpen, attempt])

  useEffect(() => {
    if (!isOpen || !editable) return
    const refresh = () => setAttempt(value => value + 1)
    const unsubscribe = wsService.on('catalog:changed', refresh)
    const reconnect = wsService.on('connection:reconnected', refresh)
    return () => { unsubscribe(); reconnect() }
  }, [editable, isOpen])

  const filteredMembers = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('vi')
    return members.filter(member => `${member.fullName} ${member.email}`.toLocaleLowerCase('vi').includes(term))
  }, [members, query])

  async function toggle(member: AssignableMember, selected: boolean) {
    if (busy.current || !editable) return
    busy.current = true
    setPending(true)
    setMutationError('')
    const controller = new AbortController()
    operation.current = controller
    try {
      await toggleAssignee(board.id, card.id, member.id, selected, { member, signal: controller.signal })
    } catch (cause) {
      if (controller.signal.aborted || cause instanceof StaleAssigneeMutationError) return
      const message = cause instanceof Error ? cause.message : 'Không thể cập nhật thành viên.'
      setMutationError(message)
      onError?.(message)
    } finally {
      if (!controller.signal.aborted && operation.current === controller) {
        busy.current = false
        setPending(false)
      }
    }
  }

  const retry = () => {
    setLoaded(false)
    setLoadingError('')
    setAttempt(value => value + 1)
  }

  return <section aria-label="Thành viên" className="relative min-w-0 space-y-2">
    {!compact && <h3 className="text-xs font-medium text-[var(--clr-text-muted)]">Thành viên</h3>}
    <div className="flex min-h-8 flex-wrap items-center gap-2">
      <AssigneeAvatars members={card.assignees} className="flex flex-wrap gap-1" />
      {editable && <button ref={triggerRef} type="button" aria-label="Thành viên" aria-expanded={isOpen}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--clr-surface-badge)] text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--clr-accent-soft-border)]"
        onClick={() => setOpen(!isOpen)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>}
    </div>
    {isOpen && editable && <Popover title="Thành viên" anchorRef={triggerRef} onClose={() => setOpen(false)}>
      <label className="mb-3 flex items-center gap-2 rounded-md border px-2 py-1.5" style={{ borderColor: 'var(--clr-border-subtle)' }}>
        <Search className="h-4 w-4 shrink-0 text-[var(--clr-text-muted)]" aria-hidden="true" />
        <input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Tìm thành viên..." aria-label="Tìm thành viên"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </label>
      {!loaded && <div role="status" aria-label="Đang tải thành viên" className="space-y-2 py-1">
        {[0, 1, 2].map(item => <div key={item} className="h-10 animate-pulse rounded-md bg-[var(--clr-surface-badge)]" />)}
      </div>}
      {loaded && loadingError && <div className="space-y-2 text-sm">
        <p role="alert">{loadingError}</p>
        <button type="button" className="label-button" onClick={retry}>Thử lại</button>
      </div>}
      {loaded && !loadingError && <fieldset disabled={pending} aria-busy={pending} className="max-h-64 space-y-1 overflow-y-auto">
        <legend className="sr-only">Chọn thành viên</legend>
        {filteredMembers.map(member => <label key={member.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 hover:bg-[var(--clr-surface-hover)]">
          <MemberAvatar member={member} />
          <span className="min-w-0 flex-1 break-words text-sm">{member.fullName || member.email}</span>
          <input type="checkbox" aria-label={member.fullName || member.email}
            checked={card.assignees?.some(item => item.id === member.id) ?? false}
            onChange={event => { void toggle(member, event.target.checked) }} />
        </label>)}
        {!filteredMembers.length && <p className="px-2 py-3 text-sm text-[var(--clr-text-muted)]">
          {members.length ? 'Không tìm thấy thành viên phù hợp.' : 'Chưa có thành viên trong bảng.'}
        </p>}
      </fieldset>}
      {mutationError && <p role="alert" className="mt-2 text-sm text-red-400">{mutationError}</p>}
    </Popover>}
  </section>
}
