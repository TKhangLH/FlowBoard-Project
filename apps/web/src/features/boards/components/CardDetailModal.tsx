import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import type { BoardCardItem } from '../types/board.types'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { CardDescription } from './CardDescription'
import './CardDetailModal.css'

interface CardDetailModalProps {
  card: BoardCardItem
  role: unknown
  returnFocusTo: HTMLElement
  onClose: () => void
}

export function CardDetailModal(props: CardDetailModalProps) {
  const canEdit = props.card.description !== undefined && canBoard(normalizeBoardRole(props.role), 'card:update')
  // A different source or revoked permission starts a fresh UI-only draft.
  // Reset during reconciliation so an old draft never flashes in Preview.
  return <CardDetailSession key={JSON.stringify([props.card.id, props.card.description, canEdit])} {...props} canEdit={canEdit} />
}

function CardDetailSession({ card, canEdit, returnFocusTo, onClose }: CardDetailModalProps & { canEdit: boolean }) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const editTabRef = useRef<HTMLButtonElement>(null)
  const previewTabRef = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<'edit' | 'preview'>('preview')
  const [draft, setDraft] = useState(card.description ?? '')
  const isDirty = draft !== (card.description ?? '')

  useLayoutEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    closeRef.current?.focus()
    return () => {
      dialog.close()
      if (returnFocusTo.isConnected) returnFocusTo.focus()
    }
  }, [returnFocusTo])

  const selectTab = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 'edit' : event.key === 'End' ? 'preview' : mode === 'edit' ? 'preview' : 'edit'
    setMode(next)
    const tabRef = next === 'edit' ? editTabRef : previewTabRef
    tabRef.current?.focus()
  }

  const containFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return
    const dialog = event.currentTarget
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, textarea, input, select, a[href], [tabindex]'))
      .filter(element => element.tabIndex >= 0 && !element.hasAttribute('disabled'))
    const first = controls[0]
    const last = controls.at(-1)
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="card-detail-dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      data-no-drag
      onKeyDown={containFocus}
      onCancel={(event) => { event.preventDefault(); onClose() }}
    >
      <header className="card-detail-dialog__header">
        <h2 id={`${id}-title`}>{card.title}</h2>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Đóng chi tiết thẻ">
          <X aria-hidden="true" />
        </button>
      </header>
      <section className="card-detail-dialog__description" aria-label="Mô tả thẻ">
        <h3>Mô tả</h3>
        {card.description === undefined ? (
          <p role="status">Chưa có dữ liệu mô tả cho thẻ này.</p>
        ) : (
          <>
            {canEdit && (
              <>
                <p id={`${id}-notice`} className="card-detail-dialog__notice">
                  Chỉ chỉnh sửa và xem trước. Chưa hỗ trợ lưu mô tả.
                </p>
                <div role="tablist" aria-label="Chế độ mô tả" className="card-detail-dialog__tabs">
                  <button ref={editTabRef} type="button" role="tab" id={`${id}-edit`} aria-controls={`${id}-panel`}
                    aria-selected={mode === 'edit'} tabIndex={mode === 'edit' ? 0 : -1}
                    onKeyDown={selectTab} onClick={() => setMode('edit')}>Edit</button>
                  <button ref={previewTabRef} type="button" role="tab" id={`${id}-preview`} aria-controls={`${id}-panel`}
                    aria-selected={mode === 'preview'} tabIndex={mode === 'preview' ? 0 : -1}
                    onKeyDown={selectTab} onClick={() => setMode('preview')}>Preview</button>
                </div>
              </>
            )}
            <div id={`${id}-panel`} role={canEdit ? 'tabpanel' : undefined}
              aria-labelledby={canEdit ? `${id}-${mode}` : undefined} tabIndex={canEdit && mode === 'preview' ? 0 : undefined}>
              {canEdit && mode === 'edit' ? (
                <>
                  <label htmlFor={`${id}-draft`}>Mô tả Markdown</label>
                  <textarea id={`${id}-draft`} value={draft} onChange={(event) => setDraft(event.target.value)}
                    aria-describedby={`${id}-notice`} rows={10} spellCheck={false} />
                </>
              ) : <CardDescription description={canEdit ? draft : card.description ?? ''} />}
            </div>
            {canEdit && (
              <footer className="card-detail-dialog__footer">
                <p role="status">{isDirty ? 'Thay đổi chưa được lưu. Đóng chi tiết sẽ bỏ bản nháp.' : 'Chưa có thay đổi.'}</p>
                <button type="button" onClick={() => { setDraft(card.description ?? ''); setMode('preview'); previewTabRef.current?.focus() }}>
                  Hủy chỉnh sửa
                </button>
              </footer>
            )}
          </>
        )}
      </section>
    </dialog>
  )
}
