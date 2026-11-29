import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { X } from 'lucide-react'

export function Popover({ title, anchorRef, onClose, align = 'start', children }: {
  title: string
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  align?: 'start' | 'end'
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number }>({ top: 0, left: 8, maxHeight: 0 })

  useLayoutEffect(() => {
    const place = () => {
      const anchor = anchorRef.current?.getBoundingClientRect()
      const panel = panelRef.current?.getBoundingClientRect()
      if (!anchor || !panel) return
      const gap = 8
      const width = Math.min(panel.width || 304, window.innerWidth - 16)
      const left = Math.max(8, Math.min(align === 'end' ? anchor.right - width : anchor.left, window.innerWidth - width - 8))
      const below = window.innerHeight - anchor.bottom - gap
      const above = anchor.top - gap
      const placeBelow = below >= Math.min(panel.height, 220) || below >= above
      const maxHeight = Math.max(120, (placeBelow ? below : above) - 8)
      const top = placeBelow ? anchor.bottom + gap : Math.max(8, anchor.top - gap - Math.min(panel.height, maxHeight))
      setPosition({ top, left, maxHeight })
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    if (panelRef.current) observer?.observe(panelRef.current)
    const layout = anchorRef.current?.closest('.card-detail-layout')
    if (layout) observer?.observe(layout)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { observer?.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [align, anchorRef])

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node) || panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onClose()
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
      anchorRef.current?.focus()
    }
    document.addEventListener('pointerdown', closeOutside, true)
    document.addEventListener('keydown', closeOnEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true)
      document.removeEventListener('keydown', closeOnEscape, true)
    }
  }, [anchorRef, onClose])

  return <div ref={panelRef} role="dialog" aria-labelledby={titleId}
    className="fixed z-[80] w-[min(304px,calc(100vw-1rem))] overflow-y-auto rounded-xl border p-3 shadow-2xl"
    style={{ top: position.top, left: position.left, maxHeight: position.maxHeight || 'calc(100dvh - 1rem)', backgroundColor: 'var(--clr-surface-card)', borderColor: 'var(--clr-border-subtle)', color: 'var(--clr-text)' }}>
    <header className="mb-3 flex items-center justify-between gap-3 border-b pb-2" style={{ borderColor: 'var(--clr-border-subtle)' }}>
      <h3 id={titleId} className="min-w-0 flex-1 text-center text-sm font-semibold">{title}</h3>
      <button type="button" className="rounded p-1 text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)]"
        aria-label="Đóng popover" onClick={() => { onClose(); anchorRef.current?.focus() }}>
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </header>
    {children}
  </div>
}
