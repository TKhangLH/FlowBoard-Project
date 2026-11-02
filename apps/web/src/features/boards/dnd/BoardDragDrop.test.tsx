// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState, useSyncExternalStore } from 'react'
import { BoardDragDrop, DroppableCardList, SortableKanbanCard } from './BoardDragDrop'
import { createMoveController } from './controller'
import { intentAt, projectMove } from './model'
import { KanbanBoard } from '../components/KanbanBoard'
import * as dataMode from '../../../dataMode'
import { useBoardStore } from '../stores/useBoardStore'
import { boardMoveController } from './storePort'
import type { Board } from '../types/board.types'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const initial = (): Board => ({ id: 'component', workspaceId: 'synthetic', name: 'Component Board', role: 'Member',
  lists: [{ id: 'todo', title: 'Todo', cards: [{ id: 'alpha', title: 'Alpha' }] }, { id: 'empty', title: 'Empty', cards: [] }] })

function setup(role: Board['role']) {
  let board: Board = { ...initial(), role }
  let resolveMove!: () => void
  const listeners = new Set<() => void>()
  const adapter = { loadBoard: vi.fn(async () => structuredClone(board)), move: vi.fn(() => new Promise<void>(resolve => { resolveMove = resolve })) }
  const controller = createMoveController({ read: () => board, session: () => 'synthetic-actor',
    update: (_, update) => { board = update(board); listeners.forEach(listener => listener()) } }, adapter)
  function Fixture() {
    const current = useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => board)
    const [editing, setEditing] = useState(false)
    return <BoardDragDrop board={current} controller={controller}>
      <button onClick={() => setEditing(value => !value)}>Toggle editor</button>
      {editing ? <ul><SortableKanbanCard card={{ id: 'alpha', title: 'Alpha' }} isEditing /></ul>
        : current.lists.map(list => <DroppableCardList key={list.id} list={list} />)}
    </BoardDragDrop>
  }
  return { Fixture, controller, adapter, resolve: () => resolveMove(), board: () => board }
}

describe('DnD component integration (DOM, not browser geometry)', () => {
  it('enables the focusable Card surface only after permission loads and disables it while editing', async () => {
    const f = setup('Member'); render(<f.Fixture />)
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeNull()
    const surface = await screen.findByRole('listitem', { name: 'Di chuyển thẻ Alpha' })
    expect(surface.style.touchAction).not.toBe('none')
    expect(surface.getAttribute('tabindex')).toBe('0')
    expect(surface.getAttribute('aria-describedby')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Toggle editor' }))
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeNull()
    expect(screen.getByText('Alpha')).toBeTruthy()
  })
  it.each(['Observer', undefined] as const)('does not expose a drag activator for role %s', async role => {
    const f = setup(role); render(<f.Fixture />)
    await waitFor(() => expect(f.controller.getState('component').roleLoaded).toBe(true))
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeNull()
  })
  it('disables surface activation while pending and restores it after reconciliation', async () => {
    const f = setup('Member'); render(<f.Fixture />)
    await screen.findByRole('listitem', { name: 'Di chuyển thẻ Alpha' })
    let request!: Promise<boolean>
    act(() => { request = f.controller.move(intentAt(f.board(), 'alpha', 'empty', 0)!) })
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeNull()
    expect(screen.getByText('Đang lưu vị trí…').getAttribute('role')).toBe('status')
    await act(async () => { f.resolve(); await request })
    expect(screen.getByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeTruthy()
    expect(f.board().lists[1].cards[0].id).toBe('alpha')
  })
  it('enables local FE moves on the main data mode without fetching or claiming server persistence', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    useBoardStore.setState({ boards: [initial()] })
    function LiveBoard() {
      const board = useBoardStore(state => state.boards[0])
      return <KanbanBoard board={board} onBack={() => {}} />
    }
    render(<LiveBoard />)
    await screen.findByRole('listitem', { name: 'Di chuyển thẻ Alpha' })
    expect(screen.queryByText('Vị trí thẻ chưa lưu lên máy chủ.')).toBeNull()
    await act(async () => {
      await boardMoveController.move(intentAt(useBoardStore.getState().boards[0], 'alpha', 'empty', 0)!)
    })
    expect(useBoardStore.getState().boards[0].lists[0].cards).toEqual([])
    expect(useBoardStore.getState().boards[0].lists[1].cards).toEqual([{ id: 'alpha', title: 'Alpha' }])
    expect(screen.getByText('Vị trí thẻ chưa lưu lên máy chủ.').getAttribute('role')).toBe('status')
    expect(screen.getByText('Alpha')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
  it('unmount prevents a delayed snapshot from modifying a different Board', async () => {
    let board = initial()
    let resolve!: (value: Board) => void
    const write = vi.fn()
    const controller = createMoveController({ read: () => board, update: write, session: () => 'actor' }, {
      loadBoard: () => new Promise<Board>(yes => { resolve = yes }), move: async () => {},
    })
    const view = render(<BoardDragDrop board={board} controller={controller}><DroppableCardList list={board.lists[0]} /></BoardDragDrop>)
    view.unmount()
    const snapshot = projectMove(board, intentAt(board, 'alpha', 'empty', 0)!)!
    board = { ...board, id: 'other-board' }
    await act(async () => resolve(snapshot))
    expect(write).not.toHaveBeenCalled()
  })
  it('clears an active gesture when external inline-edit state becomes true', async () => {
    const f = setup('Member')
    const content = (editing: boolean) => <BoardDragDrop board={f.board()} controller={f.controller}>
      {f.board().lists.map(list => <DroppableCardList key={list.id} list={list} isCardEditing={() => editing} />)}
    </BoardDragDrop>
    const view = render(content(false))
    const card = await screen.findByRole('listitem', { name: 'Di chuyển thẻ Alpha' })
    card.focus()
    fireEvent.keyDown(card, { code: 'Space', key: ' ' })
    await waitFor(() => expect(view.container.querySelector('[data-drop-placeholder]')).not.toBeNull())
    view.rerender(content(true))
    expect(view.container.querySelector('[data-drop-placeholder]')).toBeNull()
    expect(screen.queryByRole('listitem', { name: 'Di chuyển thẻ Alpha' })).toBeNull()
    fireEvent.keyDown(document, { code: 'Escape', key: 'Escape' })
    expect(f.adapter.move).not.toHaveBeenCalled()
  })
})
