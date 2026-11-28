import { createContext, Fragment, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import type { CollisionDetection, DragMoveEvent, KeyboardCoordinateGetter } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Board, BoardCardItem, BoardList } from '../types/board.types'
import { KanbanCard } from '../components/KanbanCard'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { intentAt } from './model'
import type { MoveController } from './controller'
import { isCardDragOrigin } from './cardActivation'

interface Slot { listId: string; index: number }
interface DragState {
  boardId?: string
  canUpdateCard?: boolean
  enabled: boolean
  activeId: string | null
  slot: Slot | null
  allowNextClick: () => void
  suppressClick: () => boolean
  cancelEditingDrag: (cardId: string) => void
}
const DragContext = createContext<DragState>({ enabled: false, activeId: null, slot: null,
  allowNextClick: () => {}, suppressClick: () => false, cancelEditingDrag: () => {} })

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
  const [slot, setSlot] = useState<Slot | null>(null)
  const slotRef = useRef(slot)
  const keyboardTarget = useRef<Slot | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const gestureCancelled = useRef(false)
  const restoreKeyboardFocus = useRef<string | null>(null)
  // Survives a Card moving to another List (and remounting). The next deliberate
  // pointer/key gesture clears it; a trailing synthetic touch click does not.
  const suppressClickUntil = useRef(0)
  const [dragOrder, setDragOrder] = useState('')
  const boardOrder = JSON.stringify(board.lists.map(list => [list.id, list.cards.map(card => card.id)]))
  const enabled = controller.canMove(board.id)
  const activeCard = board.lists.flatMap(list => list.cards).find(card => card.id === activeId)
  const chooseSlot = (next: Slot | null) => { slotRef.current = next; setSlot(next) }
  const clear = () => {
    if (suppressClickUntil.current) suppressClickUntil.current = Date.now() + 700
    gestureCancelled.current = true; keyboardTarget.current = null
    setActiveId(null); chooseSlot(null); pointer.current = null
  }

  useEffect(() => {
    void controller.open(board.id)
    return () => controller.close(board.id)
  }, [board.id, controller])

  // Permission revocation, external refetch or an inline editor cancels the current gesture.
  const cancelled = !enabled || (activeId !== null && boardOrder !== dragOrder)
  const effectiveActiveId = cancelled ? null : activeId
  const effectiveSlot = effectiveActiveId ? slot : null

  const listElements = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-card-list]') ?? [])
  const cardElements = (listId: string, excludedId = activeId) => {
    const list = listElements().find(element => element.dataset.cardList === listId)
    return Array.from(list?.querySelectorAll<HTMLElement>('[data-card-id]') ?? []).filter(element => element.dataset.cardId !== excludedId)
  }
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
    chooseSlot(keyboardTarget.current)
    const region = listElements().find(element => element.dataset.cardList === list.id)?.getBoundingClientRect()
    if (!region || !context.collisionRect) return
    const elements = cardElements(list.id, String(context.active?.id))
    const before = elements[index]?.getBoundingClientRect()
    const last = elements.at(-1)?.getBoundingClientRect()
    const y = before ? before.top + 1 : last ? last.bottom + 5 : region.top + region.height / 2
    const x = region.left + region.width / 2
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
    const cards = cardElements(listId)
    const index = cards.findIndex(element => {
      const bounds = element.getBoundingClientRect()
      return y < bounds.top + bounds.height / 2
    })
    chooseSlot({ listId, index: index < 0 ? cards.length : index })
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
        className={state.message.startsWith('Không thể lưu') ? 'fixed bottom-4 right-4 z-50 max-w-md rounded-lg border bg-red-950 p-4 text-sm text-white shadow-lg' : 'mb-2 text-xs'}>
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
          gestureCancelled.current = false
          suppressClickUntil.current = Infinity
          setDragOrder(boardOrder)
          setActiveId(cardId)
          const initialSlot = { listId: source.id, index: source.cards.findIndex(card => card.id === cardId) }
          keyboardTarget.current = event.activatorEvent instanceof KeyboardEvent ? initialSlot : null
          chooseSlot(initialSlot)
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
          if (intent) void controller.move(intent).finally(() => {
            // Pending API writes temporarily disable the activator. Restore the
            // keyboard user's focus after it is enabled, unless they moved focus.
            if (!keyboard) return
            requestAnimationFrame(() => {
              if (restoreKeyboardFocus.current !== intent.cardId) return
              restoreKeyboardFocus.current = null
              const active = document.activeElement
              // dnd-kit's own restoration may focus the Card's details button.
              // Explicit new pointer/key gestures above cancel our restoration.
              if (active !== document.body && active !== focused
                && !(active instanceof HTMLElement && active.closest<HTMLElement>('[data-card-id]')?.dataset.cardId === intent.cardId)) return
              const card = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-card-id]') ?? [])
                .find(element => element.dataset.cardId === intent.cardId)
              if (card && card.tabIndex >= 0) card.focus()
            })
          })
        }}>
        <DragContext.Provider value={{ boardId: board.id, canUpdateCard: canBoard(normalizeBoardRole(board.role), 'card:update'),
          enabled, activeId: effectiveActiveId, slot: effectiveSlot,
          allowNextClick: () => { if (!activeId) suppressClickUntil.current = 0 },
          suppressClick: () => Date.now() < suppressClickUntil.current,
          cancelEditingDrag: cardId => { if (activeId === cardId) clear() } }}>{children}</DragContext.Provider>
        <DragOverlay dropAnimation={null}>{effectiveActiveId && activeCard ? <div className="w-[272px] rotate-1 rounded-lg border border-indigo-400 shadow-2xl">
          <KanbanCard card={activeCard} boardId={board.id} canUpdate={false} />
        </div> : null}</DragOverlay>
      </DndContext>
    </div>
  )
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
  const placeholderIndex = drag.slot?.listId === list.id ? drag.slot.index : -1
  let slot = 0
  const marker = (index: number) => placeholderIndex === index && <li key="placeholder" role="presentation"
    data-drop-placeholder={`${list.id}:${index}`} className="relative h-2 rounded border-2 border-dashed border-indigo-400 bg-indigo-500/20">
    <span className="sr-only">Thả tại vị trí {index + 1} trong {list.title}</span>
  </li>
  return (
    <div ref={setNodeRef} data-card-list={list.id} className={`min-h-20 rounded-lg ${isOver ? 'ring-2 ring-indigo-400/70' : ''}`}>
      <SortableContext items={list.cards.map(card => card.id)} strategy={verticalListSortingStrategy}>
        <ul className="min-h-20 space-y-2" aria-label={`Thẻ trong ${list.title}`}>
          {list.cards.map(card => {
            const before = card.id !== drag.activeId ? marker(slot++) : null
            return (
              <Fragment key={card.id}>
                {before}
                <SortableKanbanCard
                  card={card}
                  boardId={boardId}
                  canUpdate={canUpdateCard}
                  isEditing={isCardEditing?.(card.id)}
                  onEditingChange={onCardEditChange ? (editing) => onCardEditChange(card.id, editing) : undefined}
                />
              </Fragment>
            )
          })}
          {marker(slot)}
        </ul>
      </SortableContext>
    </div>
  )
}

/** Uyên can pass isEditing without moving title or input handlers into DnD code. */
export function SortableKanbanCard({
  card,
  boardId,
  canUpdate,
  isEditing = false,
  onEditingChange,
  children,
}: {
  card: BoardCardItem
  boardId?: string
  canUpdate?: boolean
  isEditing?: boolean
  onEditingChange?: (isEditing: boolean) => void
  children?: ReactNode
}) {
  const drag = useContext(DragContext)
  const [localEditing, setLocalEditing] = useState(false)
  const effectiveEditing = isEditing || localEditing
  const effectiveBoardId = boardId ?? drag.boardId
  const effectiveCanUpdate = canUpdate ?? drag.canUpdateCard ?? false
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, isDragging } = useSortable({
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
  return <KanbanCard card={card} boardId={effectiveBoardId} canUpdate={effectiveCanUpdate} isEditing={effectiveEditing}
    onEditingChange={editing => {
      setLocalEditing(editing)
      onEditingChange?.(editing)
    }}
    containerRef={setCardRef}
    containerProps={{ ...(enabled ? attributes : {}), role: 'listitem', 'data-card-id': card.id, 'data-dragging': isDragging,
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
      style: { opacity: isDragging ? 0.3 : 1, transform: isDragging ? CSS.Transform.toString(transform) : undefined },
    }}>{children}</KanbanCard>
}
