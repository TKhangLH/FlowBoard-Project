import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { intentAt, orderSignature, projectMove, reconcileBoard } from './model'
import type { CardMoveAdapter, CardMoveWriter, MoveCardIntent } from './model'
import type { Board } from '../types/board.types'
import { sortBoardCards } from './position'

export interface BoardMovePort {
  read(boardId: string): Board | undefined
  update(boardId: string, update: (current: Board) => Board): void
  /** Actor identity, not the access token (refresh must not invalidate an operation). */
  session(): unknown
}
export interface MoveState {
  phase: 'loading' | 'ready' | 'pending' | 'blocked'
  message: string
  roleLoaded: boolean
}
const initial: MoveState = { phase: 'loading', message: '', roleLoaded: false }
const allowed = (board?: Board) => !!board && canBoard(normalizeBoardRole(board.role), 'card:update')

/** One controller owns the pending lock across mount/unmount for each Board. */
export function createMoveController(port: BoardMovePort, adapter?: CardMoveAdapter, writer?: CardMoveWriter) {
  const entries = new Map<string, { state: MoveState; generation: number; active: boolean;
    pending: boolean; localDirty: boolean; abort?: AbortController; session?: unknown; loadedRole?: Board['role'] }>()
  const listeners = new Set<() => void>()
  const entry = (id: string) => {
    if (!entries.has(id)) entries.set(id, { state: initial, generation: 0, active: false, pending: false, localDirty: false })
    return entries.get(id)!
  }
  const publish = (id: string, state: MoveState) => {
    entry(id).state = state
    listeners.forEach(listener => listener())
  }
  const valid = (id: string, generation: number, session: unknown) => {
    const item = entry(id)
    return item.active && item.generation === generation && port.session() === session && !!port.read(id)
  }
  async function load(id: string, generation: number, session: unknown, baseline: Board, message = '') {
    if (!adapter) return
    const item = entry(id)
    const abort = new AbortController()
    item.abort = abort
    // A read racing another local update must be repeated, never applied over it.
    for (let attempt = 0; attempt < 3; attempt++) {
      const beforeRead = port.read(id)
      if (!beforeRead || !valid(id, generation, session)) return
      const snapshot = await adapter.loadBoard(id, abort.signal)
      if (!valid(id, generation, session)) return
      if (snapshot.id !== id) throw new Error('Wrong Board snapshot')
      const ids = snapshot.lists.flatMap(list => list.cards.map(card => card.id))
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate Card in snapshot')
      if (port.read(id) !== beforeRead) continue
      port.update(id, current => sortBoardCards(reconcileBoard(snapshot, current, baseline)))
      item.loadedRole = snapshot.role
      publish(id, { phase: 'ready', roleLoaded: true, message })
      return
    }
    throw new Error('Board changed while synchronizing')
  }
  async function open(id: string) {
    const item = entry(id)
    item.abort?.abort()
    item.active = true
    const generation = ++item.generation
    const session = port.session()
    if (item.session !== session) item.localDirty = false
    item.session = session
    publish(id, { phase: item.pending ? 'pending' : 'loading', roleLoaded: false, message: '' })
    if (item.pending) return
    const board = port.read(id)
    if (!board) return
    if (!adapter) {
      // The Board loading flow supplies the local guard; the PATCH also authorizes
      // the write on the server. There is no full Board read in the HTTP contract.
      publish(id, { phase: 'ready', roleLoaded: true,
        message: item.localDirty ? 'Vị trí thẻ chưa lưu lên máy chủ.' : '' })
      return
    }
    try { await load(id, generation, session, board) }
    catch {
      if (valid(id, generation, session)) publish(id, { phase: 'blocked', roleLoaded: false,
        message: 'Không tải được quyền và thứ tự thẻ. Hãy thử đồng bộ lại.' })
    }
  }
  function close(id: string) {
    const item = entry(id)
    item.active = false
    item.generation++
    item.abort?.abort()
  }
  function canMove(id: string) {
    const item = entry(id)
    const board = port.read(id)
    return item.active && !item.pending && item.state.phase === 'ready' && item.state.roleLoaded
      && item.session === port.session() && (!adapter || item.loadedRole === board?.role) && allowed(board)
  }
  async function move(intent: MoveCardIntent) {
    const id = intent.boardId
    const item = entry(id)
    const before = port.read(id)
    if (!before || !canMove(id)) return false
    let projected = projectMove(before, intent)
    if (!projected || orderSignature(projected) === orderSignature(before)) return false
    if (!adapter && writer?.prepare && writer.enabled()) {
      try {
        const position = writer.prepare(intent, before)
        projected = { ...projected, lists: projected.lists.map(list => list.id === intent.targetListId ? {
          ...list, cards: list.cards.map(card => card.id === intent.cardId ? { ...card, position } : card),
        } : list) }
      } catch (error) {
        publish(id, { phase: 'ready', roleLoaded: true,
          message: `Không thể lưu vị trí thẻ. ${error instanceof Error ? error.message : 'Khóa thứ tự không hợp lệ.'}` })
        return false
      }
    }
    if (!adapter && writer?.enabled()) {
      const source = before.lists.find(list => list.id === intent.sourceListId)!
      const reverse = intentAt(projected, intent.cardId, source.id, source.cards.findIndex(card => card.id === intent.cardId))!
      const generation = item.generation
      const session = port.session()
      const abort = new AbortController()
      item.abort = abort
      item.pending = true
      port.update(id, () => projected)
      publish(id, { phase: 'pending', roleLoaded: true, message: 'Đang lưu vị trí…' })
      try {
        const result = await writer.move(intent, before, abort.signal)
        const current = port.read(id)
        if (port.session() !== session || !current) return false
        // A PATCH snapshot must not replace labels, deadlines, checklist data or
        // edits made during the request. Only its ordering key belongs to this write.
        const target = current.lists.find(list => list.id === intent.targetListId)
        const moved = target?.cards.find(card => card.id === intent.cardId)
        if (moved && moved.position !== result.position) {
          port.update(id, board => ({ ...board, lists: board.lists.map(list => list === target
            ? { ...list, cards: list.cards.map(card => card === moved ? { ...card, position: result.position } : card) } : list) }))
        }
        publish(id, { phase: 'ready', roleLoaded: true, message: '' })
        return true
      } catch (error) {
        // A final 401 clears the actor through the shared API client. Undo this
        // operation's projection on logout, but never touch another actor's Board.
        const loggedOut = typeof error === 'object' && error !== null && 'status' in error
          && error.status === 401 && port.session() === null
        if ((port.session() !== session && !loggedOut) || !port.read(id)) return false
        port.update(id, current => {
          const originalIds = new Set(before.lists.flatMap(list => list.cards.map(card => card.id)))
          const order = (board: Board) => JSON.stringify(board.lists.map(list => [list.id, list.cards.filter(card => originalIds.has(card.id)).map(card => card.id)]))
          if (order(current) !== order(projected)) return current
          const restored = projectMove(current, reverse)
          if (!restored) return current
          const original = source.cards.find(card => card.id === intent.cardId)!
          return { ...restored, lists: restored.lists.map(list => list.id === intent.sourceListId ? { ...list, cards: list.cards.map(card => {
            if (card.id !== intent.cardId) return card
            const { position: _position, ...fields } = card
            return original.position === undefined ? fields : { ...fields, position: original.position }
          }) } : list) }
        })
        const message = error instanceof Error && 'status' in error ? error.message
          : 'Không xác nhận được lần di chuyển với máy chủ. Vui lòng kiểm tra lại trước khi thử tiếp.'
        publish(id, { phase: 'ready', roleLoaded: true, message: `Không thể lưu vị trí thẻ. ${message}` })
        return false
      } finally {
        item.pending = false
        if (item.active && item.generation !== generation) void open(id)
        else if (item.active) publish(id, { ...item.state })
      }
    }
    if (!adapter) {
      port.update(id, () => projected)
      item.localDirty = true
      publish(id, { phase: 'ready', roleLoaded: true, message: 'Vị trí thẻ chưa lưu lên máy chủ.' })
      return true
    }
    const source = before.lists.find(list => list.id === intent.sourceListId)!
    const reverse = intentAt(projected, intent.cardId, source.id, source.cards.findIndex(card => card.id === intent.cardId))!
    const generation = item.generation
    const session = port.session()
    const abort = new AbortController()
    item.abort = abort
    item.pending = true
    port.update(id, () => projected)
    publish(id, { phase: 'pending', roleLoaded: true, message: 'Đang lưu vị trí…' })
    try {
      await adapter.move(intent, abort.signal)
      if (valid(id, generation, session)) await load(id, generation, session, before)
      return true
    } catch (error) {
      if (!valid(id, generation, session)) return false
      // HTTP errors are definitive rejections. Network/abort may already have committed.
      const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined
      if (typeof status === 'number' && status >= 400 && status < 500) {
        port.update(id, current => {
          // Only undo our ordering; preserve edits, additions, or external replacements.
          const cardOrder = (board: Board) => board.lists.map(list => [list.id,
            list.cards.filter(card => before.lists.some(old => old.cards.some(c => c.id === card.id))).map(card => card.id)])
          if (JSON.stringify(cardOrder(current)) !== JSON.stringify(cardOrder(projected))) return current
          return projectMove(current, reverse) ?? current
        })
      }
      if (status === 401 || status === 403) {
        publish(id, { phase: 'blocked', roleLoaded: false,
          message: status === 401 ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.' : 'Bạn không còn quyền di chuyển thẻ.' })
        return false
      }
      try {
        await load(id, generation, session, before, 'Không xác nhận được lần di chuyển. Đã đồng bộ lại thứ tự; hãy kiểm tra trước khi kéo tiếp.')
      } catch {
        if (valid(id, generation, session)) publish(id, { phase: 'blocked', roleLoaded: false,
          message: 'Chưa đồng bộ được thứ tự. Hãy thử đồng bộ lại trước khi kéo tiếp.' })
      }
      return false
    } finally {
      item.pending = false
      if (item.active && item.generation !== generation) void open(id)
      else if (item.active) publish(id, { ...item.state })
    }
  }
  return { open, close, move, canMove, getState: (id: string) => entry(id).state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } } }
}

export type MoveController = ReturnType<typeof createMoveController>
