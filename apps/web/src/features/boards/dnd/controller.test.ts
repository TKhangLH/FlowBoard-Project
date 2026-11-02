import { describe, expect, it, vi } from 'vitest'
import { createMoveController } from './controller'
import type { CardMoveAdapter } from './model'
import { intentAt, projectMove } from './model'
import type { Board } from '../types/board.types'

function board(id = 'board'): Board { return { id, workspaceId: 'ws', name: 'Synthetic', role: 'Member',
  lists: [{ id: 'one', title: 'One', cards: [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }] }, { id: 'two', title: 'Two', cards: [] }] } }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
function setup() {
  let local: Board | undefined = board()
  let server = structuredClone(local)
  let actor = 'actor-a'
  const adapter: CardMoveAdapter = {
    loadBoard: vi.fn(async () => structuredClone(server)),
    move: vi.fn(async intent => { server = projectMove(server, intent)! }),
  }
  const controller = createMoveController({ read: id => local?.id === id ? local : undefined,
    update: (id, update) => { if (local?.id === id) local = update(local) }, session: () => actor }, adapter)
  return { controller, adapter, get local() { return local! }, set local(value) { local = value },
    get server() { return server }, set server(value) { server = value }, remove: () => { local = undefined }, setActor: (value: string) => { actor = value },
    intent: () => intentAt(local!, 'a', 'two', 0)! }
}

describe('local FE move controller (no persistence adapter)', () => {
  function localSetup(role: unknown) {
    let local: Board = { ...board(), role: role as Board['role'] }
    const update = vi.fn((_: string, change: (value: Board) => Board) => { local = change(local) })
    const controller = createMoveController({ read: id => id === local.id ? local : undefined,
      update, session: () => 'local-actor' })
    return { controller, update, get board() { return local }, set board(value) { local = value } }
  }
  it.each(['Admin', 'Member'])('permits %s local moves, preserves identity/data and reports unsaved changes', async role => {
    const f = localSetup(role)
    const card = { ...f.board.lists[0].cards[0], description: 'Preserve extra Card fields' }
    f.board.lists[0].cards[0] = card
    await f.controller.open('board')
    expect(f.controller.getState('board').message).toBe('')
    expect(await f.controller.move(intentAt(f.board, 'a', 'two', 0)!)).toBe(true)
    expect(f.board.lists[0].cards.map(item => item.id)).toEqual(['b'])
    expect(f.board.lists[1].cards[0]).toBe(card)
    expect(f.controller.getState('board').message).toBe('Vị trí thẻ chưa lưu lên máy chủ.')
    expect(f.controller.getState('board').phase).toBe('ready')
    f.controller.close('board'); await f.controller.open('board')
    expect(f.controller.getState('board').message).toBe('Vị trí thẻ chưa lưu lên máy chủ.')
  })
  it.each(['Observer', undefined, 'OWNER', 'Guest'])('blocks %s without changing membership or showing an unsaved message', async role => {
    const f = localSetup(role); await f.controller.open('board')
    expect(await f.controller.move(intentAt(f.board, 'a', 'two', 0)!)).toBe(false)
    expect(f.update).not.toHaveBeenCalled()
    expect(f.controller.getState('board').message).toBe('')
  })
  it('does not mark unchanged/invalid drops as unsaved, and rechecks current permissions', async () => {
    const f = localSetup('Member'); await f.controller.open('board')
    expect(await f.controller.move(intentAt(f.board, 'a', 'one', 0)!)).toBe(false)
    expect(await f.controller.move({ ...intentAt(f.board, 'a', 'two', 0)!, targetListId: 'outside' })).toBe(false)
    expect(f.update).not.toHaveBeenCalled()
    f.board = { ...f.board, role: 'Observer' }
    expect(await f.controller.move(intentAt(f.board, 'a', 'two', 0)!)).toBe(false)
    expect(f.controller.getState('board').message).toBe('')
    f.board = { ...f.board, role: 'Admin' }
    expect(await f.controller.move(intentAt(f.board, 'a', 'two', 0)!)).toBe(true)
  })
})

describe('injected move controller (synthetic adapters, no HTTP)', () => {
  it('does not move until current role has loaded; optimistic success reconciles', async () => {
    const f = setup()
    expect(await f.controller.move(f.intent())).toBe(false)
    await f.controller.open('board')
    const promise = f.controller.move(f.intent())
    expect(f.local.lists[1].cards[0].id).toBe('a')
    await promise
    expect(f.controller.canMove('board')).toBe(true)
    expect(f.local).toEqual(f.server)
    expect(f.adapter.move).toHaveBeenCalledTimes(1)
  })
  it.each(['Observer', undefined, 'Guest'])('blocks loaded role %s and direct action calls', async role => {
    const f = setup()
    f.server.role = role as Board['role']
    await f.controller.open('board')
    expect(await f.controller.move(f.intent())).toBe(false)
    expect(f.adapter.move).not.toHaveBeenCalled()
  })
  it('blocks permission revoked locally after load', async () => {
    const f = setup(); await f.controller.open('board')
    f.local = { ...f.local, role: 'Observer' }
    expect(await f.controller.move(f.intent())).toBe(false)
  })
  it('makes no adapter call for unchanged order or invalid target', async () => {
    const f = setup(); await f.controller.open('board')
    expect(await f.controller.move(intentAt(f.local, 'a', 'one', 0)!)).toBe(false)
    expect(await f.controller.move({ ...f.intent(), targetListId: 'outside' })).toBe(false)
    expect(f.adapter.move).not.toHaveBeenCalled()
  })
  it('serializes rapid moves per Board and unlocks only after reconciliation', async () => {
    const f = setup(); await f.controller.open('board')
    const pending = deferred<void>()
    vi.mocked(f.adapter.move).mockReturnValueOnce(pending.promise)
    const first = f.controller.move(f.intent())
    expect(await f.controller.move(intentAt(f.local, 'b', 'two', 0)!)).toBe(false)
    expect(f.adapter.move).toHaveBeenCalledTimes(1)
    pending.resolve(); await first
    expect(f.controller.canMove('board')).toBe(true)
    expect(await f.controller.move(f.intent())).toBe(true)
    expect(f.adapter.move).toHaveBeenCalledTimes(2)
  })
  it.each([401, 403])('rolls back and blocks on definitive %s without retrying move', async status => {
    const f = setup(); await f.controller.open('board')
    vi.mocked(f.adapter.move).mockRejectedValueOnce({ status })
    await f.controller.move(f.intent())
    expect(f.local.lists[0].cards.map(card => card.id)).toEqual(['a', 'b'])
    expect(f.controller.getState('board').roleLoaded).toBe(false)
    expect(f.controller.canMove('board')).toBe(false)
    expect(f.adapter.move).toHaveBeenCalledTimes(1)
  })
  it('preserves added Card and title edit through rollback/refetch', async () => {
    const f = setup(); await f.controller.open('board')
    const pending = deferred<void>(); vi.mocked(f.adapter.move).mockReturnValueOnce(pending.promise)
    const request = f.controller.move(f.intent())
    f.local = { ...f.local, lists: f.local.lists.map(list => ({ ...list, cards: list.id === 'one'
      ? [...list.cards, { id: 'new', title: 'Added' }] : list.cards.map(card => ({ ...card, title: 'Edited' })) })) }
    pending.reject({ status: 409 }); await request
    expect(f.local.lists[0].cards.map(card => card.id)).toEqual(['a', 'b', 'new'])
    expect(f.local.lists[0].cards[0].title).toBe('Edited')
    expect(f.adapter.loadBoard).toHaveBeenCalledTimes(2)
  })
  it('refetches after ambiguous network failure, including a server-side commit', async () => {
    const f = setup(); await f.controller.open('board')
    vi.mocked(f.adapter.move).mockImplementationOnce(async intent => { f.server = projectMove(f.server, intent)!; throw new TypeError('Network') })
    await f.controller.move(f.intent())
    expect(f.local).toEqual(f.server)
    expect(f.controller.canMove('board')).toBe(true)
    expect(f.adapter.move).toHaveBeenCalledTimes(1)
  })
  it('keeps gestures blocked if reconciliation fails; explicit retry reloads', async () => {
    const f = setup(); await f.controller.open('board')
    vi.mocked(f.adapter.move).mockRejectedValueOnce(new TypeError('Network'))
    vi.mocked(f.adapter.loadBoard).mockRejectedValueOnce(new TypeError('Offline'))
    await f.controller.move(f.intent())
    expect(f.controller.getState('board').phase).toBe('blocked')
    expect(f.controller.canMove('board')).toBe(false)
    await f.controller.open('board')
    expect(f.controller.canMove('board')).toBe(true)
  })
  it('discards read responses arriving out of order after close/reopen', async () => {
    const f = setup(); const old = deferred<Board>()
    vi.mocked(f.adapter.loadBoard).mockReturnValueOnce(old.promise)
    const first = f.controller.open('board')
    f.controller.close('board')
    f.server.role = 'Observer'; await f.controller.open('board')
    old.resolve(board()); await first
    expect(f.local.role).toBe('Observer')
    expect(f.controller.canMove('board')).toBe(false)
  })
  it('keeps the pending lock across unmount/remount and discards its old response', async () => {
    const f = setup(); await f.controller.open('board')
    const old = deferred<void>(); vi.mocked(f.adapter.move).mockReturnValueOnce(old.promise)
    const request = f.controller.move(f.intent())
    f.controller.close('board'); await f.controller.open('board')
    expect(f.controller.canMove('board')).toBe(false)
    old.resolve(); await request
    await vi.waitFor(() => expect(f.controller.canMove('board')).toBe(true))
    expect(f.local).toEqual(f.server)
  })
  it.each(['remove', 'actor', 'other-board'])('ignores late writes after %s', async change => {
    const f = setup(); await f.controller.open('board')
    const old = deferred<void>(); vi.mocked(f.adapter.move).mockReturnValueOnce(old.promise)
    const request = f.controller.move(f.intent())
    if (change === 'remove') f.remove()
    if (change === 'actor') f.setActor('actor-b')
    if (change === 'other-board') { f.controller.close('board'); f.local = board('other') }
    const before = f.local
    old.resolve(); await request
    expect(f.local).toBe(before)
  })
  it('repeats a read racing external refetch instead of replacing newer data', async () => {
    const f = setup(); const old = deferred<Board>()
    vi.mocked(f.adapter.loadBoard).mockReturnValueOnce(old.promise)
    const request = f.controller.open('board')
    f.local = { ...f.local, name: 'External refetch' }
    f.server.role = 'Observer'
    old.resolve(board()); await request
    expect(f.adapter.loadBoard).toHaveBeenCalledTimes(2)
    expect(f.local.name).toBe('External refetch')
    expect(f.local.role).toBe('Observer')
  })
  it('rejects a snapshot for another Board or duplicate Card IDs', async () => {
    for (const snapshot of [board('wrong'), { ...board(), lists: [board().lists[0], board().lists[0]] }]) {
      const f = setup(); vi.mocked(f.adapter.loadBoard).mockResolvedValueOnce(snapshot)
      await f.controller.open('board')
      expect(f.controller.canMove('board')).toBe(false)
    }
  })
  it('allows another Board to move while the first Board is pending', async () => {
    const boards = new Map(['first', 'second'].map(id => [id, board(id)]))
    const pending = deferred<void>()
    const adapter: CardMoveAdapter = { loadBoard: async id => structuredClone(boards.get(id)!),
      move: vi.fn(async intent => { if (intent.boardId === 'first') await pending.promise }) }
    const controller = createMoveController({ read: id => boards.get(id), session: () => 'actor',
      update: (id, update) => { boards.set(id, update(boards.get(id)!)) } }, adapter)
    await controller.open('first'); await controller.open('second')
    const first = controller.move(intentAt(boards.get('first')!, 'a', 'two', 0)!)
    expect(controller.canMove('first')).toBe(false)
    expect(await controller.move(intentAt(boards.get('second')!, 'a', 'two', 0)!)).toBe(true)
    expect(controller.canMove('second')).toBe(true)
    pending.resolve(); await first
    expect(boards.get('first')!.lists[1].cards[0].id).toBe('a')
    expect(boards.get('second')!.lists[1].cards[0].id).toBe('a')
  })
})
