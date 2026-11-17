import { useEffect, useId, useRef } from 'react'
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
    className={`absolute ${align === 'end' ? 'right-0' : 'left-0'} top-full z-50 mt-2 w-[min(304px,calc(100vw-2rem))] rounded-xl border p-3 shadow-2xl`}
    style={{ backgroundColor: 'var(--clr-surface-card)', borderColor: 'var(--clr-border-subtle)', color: 'var(--clr-text)' }}>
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
