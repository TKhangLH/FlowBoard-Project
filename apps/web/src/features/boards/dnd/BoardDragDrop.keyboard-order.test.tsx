// @vitest-environment jsdom
import { useSyncExternalStore, type ComponentProps } from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DndContext, type KeyboardCoordinateGetter } from '@dnd-kit/core'
import { BoardDragDrop } from './BoardDragDrop'
import { createMoveController } from './controller'
import type { MoveCardIntent } from './model'
import type { Board } from '../types/board.types'

const sensor = vi.hoisted(() => ({ handlers: null as unknown as ComponentProps<typeof DndContext>,
  coordinates: null as unknown as KeyboardCoordinateGetter }))
vi.mock('@dnd-kit/core', async importOriginal => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  return { ...actual,
    DndContext: (props: ComponentProps<typeof DndContext>) => {
      sensor.handlers = props
      return <actual.DndContext {...props} />
    },
    useSensor: (kind: any, options: any) => {
      if (kind === actual.KeyboardSensor) sensor.coordinates = options.coordinateGetter
      return actual.useSensor(kind, options)
    },
  }
})
vi.mock('../components/KanbanCard', () => ({ KanbanCard: () => <div>Synthetic overlay</div> }))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function setup() {
  let board: Board = { id: 'synthetic-order', name: 'Synthetic order', workspaceId: 'synthetic', role: 'Member', lists: [
    { id: 'todo', title: 'Todo', cards: [{ id: 'a', title: 'A' }] },
    { id: 'doing', title: 'Doing', cards: [] }, { id: 'done', title: 'Done', cards: [] },
  ] }
  const subscribers = new Set<() => void>()
  let resolve!: (result: { position: string }) => void
  let reject!: (error: unknown) => void
  const writer = { enabled: () => true, move: vi.fn((_intent: MoveCardIntent, _before: Board, _signal: AbortSignal) => new Promise<{ position: string }>((yes, no) => { resolve = yes; reject = no })) }
  const controller = createMoveController({ session: () => 'synthetic-actor', read: () => board,
    update: (_, update) => { board = update(board); subscribers.forEach(fn => fn()) } }, undefined, writer)
  function Fixture() {
    const current = useSyncExternalStore(fn => { subscribers.add(fn); return () => { subscribers.delete(fn) } }, () => board)
    return <BoardDragDrop board={current} controller={controller}>
      {current.lists.map(list => <div key={list.id} data-card-list={list.id}>
        {list.cards.map(card => <div key={card.id} data-card-id={card.id}>{card.title}</div>)}
      </div>)}
    </BoardDragDrop>
  }
  const view = render(<Fixture />)
  await waitFor(() => expect(controller.canMove(board.id)).toBe(true))
  const active = { id: 'a', rect: { current: { translated: { top: 0, height: 20 } } } }
  const keyboard = new KeyboardEvent('keydown', { code: 'Space' })
  const start = () => act(() => sensor.handlers.onDragStart!({ active, activatorEvent: keyboard } as any))
  const arrow = (code: string, measured = true) => act(() => sensor.coordinates(new KeyboardEvent('keydown', { code }), {
    currentCoordinates: { x: 0, y: 0 }, context: { active, collisionRect: measured ? { left: 0, top: 0, width: 100, height: 20 } : null },
  } as any))
  const feedback = (listId: string | null) => act(() => sensor.handlers.onDragOver!({ active,
    over: listId ? { data: { current: { listId } } } : null, activatorEvent: keyboard } as any))
  const drop = (listId: string | null, activatorEvent: Event = keyboard) => act(() => sensor.handlers.onDragEnd!({ active,
    over: listId ? { data: { current: { listId } } } : null, activatorEvent } as any))
  return { start, arrow, feedback, drop, writer, controller, view, board: () => board,
    revoke: () => act(() => { board = { ...board, role: 'Observer' }; subscribers.forEach(fn => fn()) }),
    resolve: () => act(async () => { resolve({ position: 'a0' }) }),
    reject: () => act(async () => { reject({ status: 409, message: 'Synthetic conflict' }) }),
  }
}

it.each([null, 'todo'])('commits the latest keyboard target before collision feedback (%s), once while pending', async stale => {
  const f = await setup()
  f.start(); f.arrow('ArrowRight'); f.feedback(stale); f.drop(stale)
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  expect(f.writer.move.mock.calls[0][0]).toMatchObject({ cardId: 'a', targetListId: 'doing' })
  expect(f.board().lists[1].cards.map(card => card.id)).toEqual(['a'])
  expect(f.controller.getState('synthetic-order').phase).toBe('pending')
  f.drop(stale)
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  await f.resolve()
  expect(f.controller.getState('synthetic-order').phase).toBe('ready')
  expect(f.board().lists.flatMap(list => list.cards)).toHaveLength(1)
})

it('uses the last key rather than a stale target through Right, Right, Left', async () => {
  const f = await setup()
  f.start(); f.arrow('ArrowRight'); f.arrow('ArrowRight'); f.arrow('ArrowLeft'); f.feedback('todo'); f.drop('todo')
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  expect(f.writer.move.mock.calls[0][0]).toMatchObject({ targetListId: 'doing' })
  await f.resolve()
})

it('accepts keyboard intent even before the first collision rectangle is measured', async () => {
  const f = await setup()
  f.start(); f.arrow('ArrowRight', false); f.drop(null)
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  expect(f.writer.move.mock.calls[0][0]).toMatchObject({ targetListId: 'doing' })
  await f.resolve()
})

it('keeps pointer target selection driven by collision feedback', async () => {
  const f = await setup()
  act(() => sensor.handlers.onDragStart!({ active: { id: 'a' }, activatorEvent: new MouseEvent('mousedown') } as any))
  f.feedback('doing'); f.drop('doing', new MouseEvent('mousedown'))
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  expect(f.writer.move.mock.calls[0][0]).toMatchObject({ targetListId: 'doing' })
  await f.resolve()
})

it('rolls back a rejected fast keyboard move without duplicating the Card or retrying', async () => {
  const f = await setup()
  f.start(); f.arrow('ArrowRight'); f.drop(null)
  expect(f.writer.move).toHaveBeenCalledTimes(1)
  await f.reject()
  expect(f.board().lists[0].cards.map(card => card.id)).toEqual(['a'])
  expect(f.board().lists[1].cards).toEqual([])
  expect(f.board().lists.flatMap(list => list.cards)).toHaveLength(1)
  expect(f.writer.move).toHaveBeenCalledTimes(1)
})

it('discards keyboard intent after Escape/cancel and permission revocation', async () => {
  const f = await setup()
  f.start(); f.arrow('ArrowRight')
  act(() => sensor.handlers.onDragCancel!({} as any))
  f.drop(null)
  expect(f.writer.move).not.toHaveBeenCalled()
  f.start(); f.arrow('ArrowRight'); f.revoke(); f.drop(null)
  expect(f.writer.move).not.toHaveBeenCalled()
})

it('still rejects a pointer drop without a collision target', async () => {
  const f = await setup()
  act(() => sensor.handlers.onDragStart!({ active: { id: 'a' }, activatorEvent: new MouseEvent('mousedown') } as any))
  f.drop(null, new MouseEvent('mousedown'))
  expect(f.writer.move).not.toHaveBeenCalled()
})
