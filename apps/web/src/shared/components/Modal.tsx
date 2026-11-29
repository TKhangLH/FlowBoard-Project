import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import './Modal.css'

/** Native modal supplies focus trapping, inert background and Escape semantics. */
export function Modal({ title, onClose, children, className, hideHeader = false, initialFocusRef, closeDisabled = false }: {
  title: string; onClose: () => void; children: ReactNode; className?: string; hideHeader?: boolean
  initialFocusRef?: { current: HTMLElement | null }
  closeDisabled?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current!
    const previousActiveElement = document.activeElement
    dialog.showModal()
    initialFocusRef?.current?.focus()
    return () => {
      dialog.close()
      if (previousActiveElement instanceof HTMLElement && previousActiveElement.isConnected) previousActiveElement.focus()
    }
  }, [])
  const isCardModal = className?.split(/\s+/).includes('flow-modal--card') ?? false
  return <dialog ref={ref} className={`flow-modal ${className ?? ''}`} aria-labelledby={titleId} aria-modal="true"
    onClick={event => {
      if (event.target !== event.currentTarget) return
      if (isCardModal) { onClose(); return }
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
    }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return
      event.stopPropagation()
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
        .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose() }}>
    <div className={isCardModal ? 'flow-modal__panel' : undefined}>
      <h2 id={titleId} className="sr-only">{title}</h2>
      {!hideHeader && <header className="mb-5 flex items-start justify-between gap-4">
        <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{title}</h2>
        <button type="button" className="label-button shrink-0 disabled:opacity-50" onClick={onClose} disabled={closeDisabled} aria-label="Đóng cửa sổ">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>}
      {children}
    </div>
  </dialog>
}
