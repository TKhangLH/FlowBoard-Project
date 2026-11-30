import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import type { CollisionDetection, DragMoveEvent, KeyboardCoordinateGetter } from '@dnd-kit/core'
import type { Board, BoardCardItem, BoardList } from '../types/board.types'
import { KanbanCard } from '../components/KanbanCard'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { intentAt, orderSignature } from './model'
import type { MoveController } from './controller'
import { isCardDragOrigin } from './cardActivation'
import { isDoneList } from '../due-date/dueDate'

interface Slot { listId: string; index: number }
interface DropTarget extends Slot { offset: number }
interface ListGeometry {
  list: HTMLElement
  cards: { top: number; bottom: number; midpoint: number }[]
}
interface DragState {
  boardId?: string
  canUpdateCard?: boolean
  enabled: boolean
  allowNextClick: () => void
  suppressClick: () => boolean
  cancelEditingDrag: (cardId: string) => void
}
const DragContext = createContext<DragState>({ enabled: false,
  allowNextClick: () => {}, suppressClick: () => false, cancelEditingDrag: () => {} })
const DropTargetContext = createContext<DropTarget | null>(null)

export interface BoardDragDropProps {
  board: Board
  controller?: MoveController
  children: ReactNode
}

export function BoardDragDrop({ board, controller, children }: BoardDragDropProps) {
  // Keying the session prevents a projection leaking between Boards.
  return controller ? <DragSession key={board.id} board={board} controller={controller}>{children}</DragSession> : <>{children}</>
}

function DragSession({ board, controller, children }: BoardDragDropProps & { controller: MoveController }) {
  const state = useSyncExternalStore(controller.subscribe, () => controller.getState(board.id), () => controller.getState(board.id))
  const [activeId, setActiveId] = useState<string | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const [slot, setSlot] = useState<DropTarget | null>(null)
  const slotRef = useRef(slot)
  const keyboardTarget = useRef<Slot | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const geometry = useRef<ListGeometry | null>(null)
  const observedList = useRef<HTMLElement | null>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const beforeDrop = useRef<{ lists: Set<string>; offsets: Map<string, number> } | null>(null)
  const animations = useRef<Animation[]>([])
  const gestureCancelled = useRef(false)
  const restoreKeyboardFocus = useRef<string | null>(null)
  // Survives a Card moving to another List (and remounting). The next deliberate
  // pointer/key gesture clears it; a trailing synthetic touch click does not.
  const suppressClickUntil = useRef(0)
  const [dragOrder, setDragOrder] = useState('')
  const boardOrder = useMemo(() => orderSignature(board), [board])
  const enabled = controller.canMove(board.id)
  const activeCard = useMemo(() => activeId
    ? board.lists.find(list => list.cards.some(card => card.id === activeId))?.cards.find(card => card.id === activeId)
    : undefined, [activeId, board.lists])
  const chooseSlot = useCallback((next: DropTarget | null) => {
    const current = slotRef.current
    if (current?.listId === next?.listId && current?.index === next?.index && current?.offset === next?.offset) return
    slotRef.current = next
    setSlot(next)
  }, [])
  const resetGeometry = useCallback(() => {
    observer.current?.disconnect()
    observedList.current = null
    geometry.current = null
  }, [])
  const clear = useCallback(() => {
    if (suppressClickUntil.current) suppressClickUntil.current = Date.now() + 700
    gestureCancelled.current = true; keyboardTarget.current = null
    activeIdRef.current = null
    setActiveId(null); chooseSlot(null); pointer.current = null
    resetGeometry()
  }, [chooseSlot, resetGeometry])

  const dragControls = useMemo<DragState>(() => ({
    boardId: board.id, canUpdateCard: canBoard(normalizeBoardRole(board.role), 'card:update'), enabled,
    allowNextClick: () => { if (!activeIdRef.current) suppressClickUntil.current = 0 },
    suppressClick: () => Date.now() < suppressClickUntil.current,
    cancelEditingDrag: cardId => { if (activeIdRef.current === cardId) clear() },
  }), [board.id, board.role, clear, enabled])

  useEffect(() => {
    void controller.open(board.id)
    return () => {
      observer.current?.disconnect()
      animations.current.forEach(animation => animation.cancel())
      controller.close(board.id)
    }
  }, [board.id, controller])

  // Permission revocation, external refetch or an inline editor cancels the current gesture.
  const cancelled = !enabled || (activeId !== null && boardOrder !== dragOrder)
  const effectiveActiveId = cancelled ? null : activeId
  const effectiveSlot = effectiveActiveId ? slot : null

  const listElements = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-card-list]') ?? [])
  const readGeometry = (listId: string, excludedId: string) => {
    const cached = geometry.current
    const list = cached?.list.dataset.cardList === listId
      ? cached.list : listElements().find(element => element.dataset.cardList === listId)
    if (!list) return null
    // Scrolling moves the list and its cards together. Rebase the pointer against
    // the live list top without rereading every card on each pointer event.
    const { top, left, width, height } = list.getBoundingClientRect()
    if (list === cached?.list) return { ...cached, top, left, width, height }
    const elements = Array.from(list.querySelectorAll<HTMLElement>('[data-card-id]'))
    if (observedList.current !== list) {
      observer.current?.disconnect()
      if (typeof ResizeObserver !== 'undefined') {
        observer.current ??= new ResizeObserver(() => { geometry.current = null })
        observer.current.observe(list)
        elements.forEach(element => observer.current?.observe(element))
      }
      observedList.current = list
    }
    const cards = elements.filter(element => element.dataset.cardId !== excludedId).map(element => {
      const rect = element.getBoundingClientRect()
      return { top: rect.top - top, bottom: rect.bottom - top, midpoint: rect.top - top + rect.height / 2 }
    })
    geometry.current = { list, cards }
    return { list, cards, top, left, width, height }
  }
  const targetAt = (listId: string, index: number, cards: ListGeometry['cards']): DropTarget => {
    const before = cards[index - 1]
    const after = cards[index]
    const offset = before && after ? (before.bottom + after.top) / 2
      : after ? after.top : before ? before.bottom : 12
    return { listId, index, offset: Math.max(1, offset - 1) }
  }
  const captureDrop = (listIds: Set<string>, excludedId: string) => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const offsets = new Map<string, number>()
    for (const list of listElements()) {
      if (!listIds.has(list.dataset.cardList!)) continue
      const viewport = list.parentElement
      const scrollTop = viewport?.scrollTop ?? 0
      const scrollBottom = viewport?.clientHeight ? scrollTop + viewport.clientHeight : Infinity
      for (const card of list.querySelectorAll<HTMLElement>('[data-card-id]')) {
        const id = card.dataset.cardId!
        const top = card.offsetTop
        if (top >= scrollBottom) break
        if (id !== excludedId && top + card.offsetHeight > scrollTop) offsets.set(id, top)
      }
    }
    beforeDrop.current = { lists: listIds, offsets }
  }
  // FLIP only for siblings in affected columns, after the optimistic reorder.
  useLayoutEffect(() => {
    const snapshot = beforeDrop.current
    if (!snapshot) return
    beforeDrop.current = null
    const shifts: Array<{ card: HTMLElement; delta: number }> = []
    for (const list of root.current?.querySelectorAll<HTMLElement>('[data-card-list]') ?? []) {
      if (!snapshot.lists.has(list.dataset.cardList!)) continue
      for (const card of list.querySelectorAll<HTMLElement>('[data-card-id]')) {
        const offset = snapshot.offsets.get(card.dataset.cardId!)
        if (offset === undefined || typeof card.animate !== 'function') continue
        const delta = offset - card.offsetTop
        if (delta) shifts.push({ card, delta })
      }
    }
    // Finish reading geometry before any animation writes can invalidate it.
    animations.current = shifts.map(({ card, delta }) => card.animate(
      [{ transform: `translate3d(0, ${delta}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
      { duration: 160, easing: 'ease-out' },
    ))
  }, [boardOrder])
  const keyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) return
    event.preventDefault()
    const current = keyboardTarget.current
    if (!current) return
    let listIndex = board.lists.findIndex(list => list.id === current.listId)
    let index = current.index
    if (event.code === 'ArrowLeft') listIndex--
    if (event.code === 'ArrowRight') listIndex++
    const list = board.lists[listIndex]
    if (!list) return
    // A sensor retains its activation callback: use the sensor's active ID, not render state.
    const cards = list.cards.filter(card => card.id !== String(context.active?.id))
    if (event.code === 'ArrowUp') index--
    if (event.code === 'ArrowDown') index++
    index = Math.max(0, Math.min(index, cards.length))
    // Keyboard intent is logical, not the collision rect during smooth scroll.
    // Commit it synchronously so a following drop or arrow cannot use an old slot.
    keyboardTarget.current = { listId: list.id, index }
    const layout = readGeometry(list.id, String(context.active?.id))
    chooseSlot(targetAt(list.id, index, layout?.cards ?? []))
    if (!layout || !context.collisionRect) return
    const before = layout.cards[index]
    const last = layout.cards.at(-1)
    const y = layout.top + (before ? before.top + 1 : last ? last.bottom + 5 : layout.height / 2)
    const x = layout.left + layout.width / 2
    return { x: currentCoordinates.x + x - (context.collisionRect.left + context.collisionRect.width / 2),
      y: currentCoordinates.y + y - (context.collisionRect.top + context.collisionRect.height / 2) }
  }
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }))
  const collision: CollisionDetection = args => {
    pointer.current = args.pointerCoordinates
    const droppableContainers = args.droppableContainers.filter(container => container.data.current?.kind === 'card-list')
    return args.pointerCoordinates ? pointerWithin({ ...args, droppableContainers }) : rectIntersection({ ...args, droppableContainers })
  }
  const locate = (event: DragMoveEvent) => {
    if (gestureCancelled.current || cancelled) { chooseSlot(null); return }
    if (keyboardTarget.current) return
    if (!event.over) { chooseSlot(null); return }
    const listId = event.over.data.current?.listId as string | undefined
    if (!listId) { chooseSlot(null); return }
    const rect = event.active.rect.current.translated
    const y = pointer.current?.y ?? (rect ? rect.top + rect.height / 2 : null)
    if (y === null) return
    const layout = readGeometry(listId, String(event.active.id))
    if (!layout) { chooseSlot(null); return }
    const localY = y - layout.top
    let low = 0
    let high = layout.cards.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (localY < layout.cards[middle].midpoint) high = middle
      else low = middle + 1
    }
    chooseSlot(targetAt(listId, low, layout.cards))
  }
  const title = activeCard?.title ?? 'thẻ'
  const location = effectiveSlot ? `${board.lists.find(list => list.id === effectiveSlot.listId)?.title}, vị trí ${effectiveSlot.index + 1}` : 'ngoài vùng thả'
  return (
    <div ref={root} onPointerDownCapture={() => { restoreKeyboardFocus.current = null }}
      onKeyDownCapture={() => { restoreKeyboardFocus.current = null }} onFocusCapture={event => {
      if ((event.target as HTMLElement).matches('input, textarea, [contenteditable="true"]')) {
        restoreKeyboardFocus.current = null
        clear()
      }
    }}>
      {state.message && <p role={state.message.startsWith('Không thể lưu') ? 'alert' : 'status'}
        className={`pointer-events-none fixed bottom-4 right-4 z-50 max-w-md rounded-lg border px-3 py-2 text-xs text-white shadow-lg ${state.message.startsWith('Không thể lưu') ? 'bg-red-950' : 'bg-slate-900'}`}>
        {state.message}
      </p>}
      {state.phase === 'blocked' && <button type="button" className="mb-3 rounded border px-2 py-1 text-sm" onClick={() => void controller.open(board.id)}>Đồng bộ lại thứ tự</button>}
      <DndContext sensors={sensors} collisionDetection={collision}
        accessibility={{ screenReaderInstructions: { draggable: 'Nhấn Space hoặc Enter để kéo. Dùng phím lên xuống để đổi vị trí, trái phải để đổi danh sách. Nhấn Space hoặc Enter để thả, Escape để hủy.' },
          announcements: {
            onDragStart: () => `Đang kéo ${title}.`,
            onDragOver: () => `${title}: ${location}.`,
            onDragMove: () => `${title}: ${location}.`,
            onDragEnd: () => 'Đã kết thúc kéo thẻ.', onDragCancel: () => 'Đã hủy kéo thẻ.',
          } }}
        onDragStart={event => {
          if (!enabled) return
          const cardId = String(event.active.id)
          const source = board.lists.find(list => list.cards.some(card => card.id === cardId))
          if (!source) return
          animations.current.forEach(animation => animation.cancel())
          animations.current = []
          resetGeometry()
          gestureCancelled.current = false
          suppressClickUntil.current = Infinity
          setDragOrder(boardOrder)
          activeIdRef.current = cardId
          setActiveId(cardId)
          const initialSlot = { listId: source.id, index: source.cards.findIndex(card => card.id === cardId) }
          keyboardTarget.current = event.activatorEvent instanceof KeyboardEvent ? initialSlot : null
          chooseSlot(targetAt(source.id, initialSlot.index, readGeometry(source.id, cardId)?.cards ?? []))
        }}
        onDragMove={locate} onDragOver={locate} onDragCancel={clear}
        onDragEnd={event => {
          const keyboard = event.activatorEvent instanceof KeyboardEvent
          const target = keyboard ? keyboardTarget.current : slotRef.current
          const intent = !gestureCancelled.current && !cancelled && (keyboard || event.over) && target ? intentAt(board, String(event.active.id), target.listId, target.index) : null
          const focused = document.activeElement
          clear()
          // The keyboard sensor can finish during document capture, before the
          // dropping key reaches our root capture handler. Arm after that event.
          queueMicrotask(() => { restoreKeyboardFocus.current = keyboard && intent ? intent.cardId : null })
          if (intent) {
            captureDrop(new Set([intent.sourceListId, intent.targetListId]), intent.cardId)
            const captured = beforeDrop.current
            void controller.move(intent).finally(() => {
              if (beforeDrop.current === captured) beforeDrop.current = null
              // Restore focus after the pending save enables the keyboard activator again.
              if (!keyboard) return
              requestAnimationFrame(() => {
                if (restoreKeyboardFocus.current !== intent.cardId) return
                restoreKeyboardFocus.current = null
                const active = document.activeElement
                if (active !== document.body && active !== focused
                  && !(active instanceof HTMLElement && active.closest<HTMLElement>('[data-card-id]')?.dataset.cardId === intent.cardId)) return
                const card = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-card-id]') ?? [])
                  .find(element => element.dataset.cardId === intent.cardId)
                if (card && card.tabIndex >= 0) card.focus()
              })
            })
          }
        }}>
        <DragContext.Provider value={dragControls}>
          <DropTargetContext.Provider value={effectiveSlot}>{children}</DropTargetContext.Provider>
        </DragContext.Provider>
        <DragOverlay dropAnimation={null} style={{ willChange: 'transform', pointerEvents: 'none' }}>{effectiveActiveId && activeCard ? <ul aria-hidden="true" inert className="w-[272px] rounded-lg border border-indigo-400 shadow-2xl motion-safe:rotate-1">
          <KanbanCard card={activeCard} boardId={board.id} canUpdate={false} />
        </ul> : null}</DragOverlay>
      </DndContext>
    </div>
  )
}

function DropMarker({ listId }: { listId: string }) {
  const target = useContext(DropTargetContext)
  if (target?.listId !== listId) return null
  return <li role="presentation" aria-hidden="true" data-drop-placeholder={`${listId}:${target.index}`}
    className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 rounded-full bg-indigo-400"
    style={{ transform: `translate3d(0, ${target.offset}px, 0)` }} />
}

/** Only this body is droppable: title editing, delete and AddCardForm stay outside it. */
export function DroppableCardList({
  list,
  boardId,
  canUpdateCard,
  isCardEditing,
  onCardEditChange,
}: {
  list: BoardList
  boardId?: string
  canUpdateCard?: boolean
  isCardEditing?: (cardId: string) => boolean
  onCardEditChange?: (cardId: string, isEditing: boolean) => void
}) {
  const drag = useContext(DragContext)
  const { setNodeRef, isOver } = useDroppable({ id: `card-list:${list.id}`, data: { kind: 'card-list', listId: list.id }, disabled: !drag.enabled })
  const done = isDoneList(list)
  return (
    <div ref={setNodeRef} data-card-list={list.id} className={`min-h-20 rounded-lg ${isOver ? 'ring-2 ring-indigo-400/70' : ''}`}>
      <ul className="relative flex min-h-20 flex-col gap-2" aria-label={`Thẻ trong ${list.title}`}>
        {list.cards.map(card => (
          <SortableKanbanCard
            key={card.id}
            card={card}
            boardId={boardId}
            canUpdate={canUpdateCard}
            done={done}
            isEditing={isCardEditing?.(card.id)}
            onCardEditChange={onCardEditChange}
          />
        ))}
        <DropMarker listId={list.id} />
      </ul>
    </div>
  )
}

/** Uyên can pass isEditing without moving title or input handlers into DnD code. */
export function SortableKanbanCard({
  card,
  boardId,
  canUpdate,
  done,
  isEditing = false,
  onEditingChange,
  onCardEditChange,
  children,
}: {
  card: BoardCardItem
  boardId?: string
  canUpdate?: boolean
  done?: boolean
  isEditing?: boolean
  onEditingChange?: (isEditing: boolean) => void
  onCardEditChange?: (cardId: string, isEditing: boolean) => void
  children?: ReactNode
}) {
  const drag = useContext(DragContext)
  const [localEditing, setLocalEditing] = useState(false)
  const effectiveEditing = isEditing || localEditing
  const effectiveBoardId = boardId ?? drag.boardId
  const effectiveCanUpdate = canUpdate ?? drag.canUpdateCard ?? false
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: card.id, disabled: !drag.enabled || effectiveEditing,
    attributes: { role: 'listitem', roleDescription: 'thẻ có thể di chuyển' },
  })
  const setCardRef = useCallback((node: HTMLLIElement | null) => {
    setNodeRef(node); setActivatorNodeRef(node)
  }, [setNodeRef, setActivatorNodeRef])
  const enabled = drag.enabled && !effectiveEditing
  const cancelEditingDrag = drag.cancelEditingDrag
  useEffect(() => {
    if (effectiveEditing) cancelEditingDrag(card.id)
  }, [effectiveEditing, card.id, cancelEditingDrag])
  const changeEditing = useCallback((editing: boolean) => {
    setLocalEditing(editing)
    onEditingChange?.(editing)
    onCardEditChange?.(card.id, editing)
  }, [card.id, onCardEditChange, onEditingChange])
  const containerProps = useMemo<NonNullable<Parameters<typeof KanbanCard>[0]['containerProps']>>(() => ({
      ...(enabled ? attributes : {}), role: 'listitem', 'data-card-id': card.id, 'data-dragging': isDragging,
      'aria-label': enabled ? `Di chuyển thẻ ${card.title}` : undefined,
      className: enabled ? 'cursor-grab focus-visible:outline-2 focus-visible:outline-indigo-400 active:cursor-grabbing' : '',
      onPointerDownCapture: drag.allowNextClick,
      onKeyDownCapture: drag.allowNextClick,
      onClickCapture: event => { if (drag.suppressClick()) { event.preventDefault(); event.stopPropagation() } },
      onDoubleClickCapture: event => { if (drag.suppressClick()) { event.preventDefault(); event.stopPropagation() } },
      onMouseDown: event => {
        if (enabled && !event.defaultPrevented && isCardDragOrigin(event.target, event.currentTarget)) listeners?.onMouseDown?.(event)
      },
      onTouchStart: event => {
        if (enabled && !event.defaultPrevented && isCardDragOrigin(event.target, event.currentTarget)) listeners?.onTouchStart?.(event)
      },
      onKeyDown: event => {
        if (enabled && !event.defaultPrevented && event.target === event.currentTarget) listeners?.onKeyDown?.(event)
      },
      style: { opacity: isDragging ? 0.3 : undefined },
    }), [attributes, card.id, card.title, drag, enabled, isDragging, listeners])
  return <KanbanCard card={card} boardId={effectiveBoardId} canUpdate={effectiveCanUpdate} done={done} isEditing={effectiveEditing}
    onEditingChange={changeEditing} containerRef={setCardRef} containerProps={containerProps}>{children}</KanbanCard>
}
