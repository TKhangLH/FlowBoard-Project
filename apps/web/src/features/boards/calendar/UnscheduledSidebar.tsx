import { useEffect, useRef, useState } from 'react'
import { Draggable } from '@fullcalendar/interaction'
import type { CalendarCard } from './calendarTypes'
import { LABEL_COLORS } from '../labels/labelData'

interface UnscheduledSidebarProps {
  cards: CalendarCard[]
  canEdit: boolean
  onUnscheduleCard: (cardId: string) => Promise<unknown>
}

export function UnscheduledSidebar({
  cards,
  canEdit,
  onUnscheduleCard,
}: UnscheduledSidebarProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const draggableRef = useRef<Draggable | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

  // Initialize Draggable for external drag into FullCalendar
  useEffect(() => {
    if (!containerRef.current || !canEdit) return

    draggableRef.current = new Draggable(containerRef.current, {
      itemSelector: '.unscheduled-card',
      eventData: (eventEl: HTMLElement) => {
        const id = eventEl.getAttribute('data-card-id') ?? ''
        const title = eventEl.getAttribute('data-card-title') ?? ''
        return {
          id,
          title,
          create: false,
        }
      },
    })

    return () => {
      draggableRef.current?.destroy()
      draggableRef.current = null
    }
  }, [canEdit, cards])

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (canEdit) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = () => {
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragOver(false)
    if (!canEdit) return

    // Extract dropped card ID
    const cardId =
      e.dataTransfer.getData('text/plain') ||
      e.dataTransfer.getData('card-id')

    if (cardId) {
      void onUnscheduleCard(cardId)
    }
  }

  return (
    <aside
      aria-label="Khu vực Chưa lên lịch"
      className="unscheduled-sidebar flex flex-col h-full"
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-sm text-[var(--clr-text)]">
          Chưa lên lịch ({cards.length})
        </h3>
      </div>

      <p className="text-xs text-[var(--clr-text-muted)] mb-3">
        {canEdit
          ? 'Kéo thẻ vào lịch để đặt hạn chót, hoặc kéo thẻ từ lịch vào đây để xóa hạn chót.'
          : 'Danh sách thẻ chưa được đặt hạn chót.'}
      </p>

      {/* Cards list */}
      <div
        ref={containerRef}
        role="list"
        aria-label="Danh sách thẻ chưa lên lịch"
        className="flex-1 overflow-y-auto max-h-[460px] pr-1 space-y-2"
      >
        {cards.length === 0 ? (
          <p
            role="status"
            className="text-xs text-[var(--clr-text-muted)] py-4 text-center italic"
          >
            Không có thẻ chưa lên lịch
          </p>
        ) : (
          cards.map(card => {
            const primaryLabel = card.labels?.[0]
            const palette =
              primaryLabel && Object.hasOwn(LABEL_COLORS, primaryLabel.color)
                ? LABEL_COLORS[primaryLabel.color as keyof typeof LABEL_COLORS]
                : null

            return (
              <div
                key={card.id}
                role="listitem"
                data-card-id={card.id}
                data-card-title={card.title}
                draggable={canEdit}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', card.id)
                  e.dataTransfer.setData('card-id', card.id)
                }}
                className="unscheduled-card"
                tabIndex={0}
              >
                <div className="text-sm font-medium text-[var(--clr-text)] line-clamp-2">
                  {card.title}
                </div>
                <div className="flex items-center justify-between mt-2 text-xs text-[var(--clr-text-muted)]">
                  <span>{card.listTitle || '—'}</span>
                  {primaryLabel && (
                    <span
                      className="px-1.5 py-0.5 rounded text-[10px]"
                      style={{
                        backgroundColor: palette?.background ?? primaryLabel.color,
                        color: palette?.text ?? '#fff',
                      }}
                    >
                      {primaryLabel.name}
                    </span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Dropzone to remove due date */}
      {canEdit && (
        <div
          role="region"
          aria-label="Khu vực thả thẻ để xóa hạn chót"
          className={`unscheduled-dropzone ${isDragOver ? 'active' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          Kéo thẻ vào đây để xóa hạn chót
        </div>
      )}
    </aside>
  )
}
