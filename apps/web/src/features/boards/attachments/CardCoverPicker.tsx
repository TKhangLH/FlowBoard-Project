import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { Check, ImagePlus, X } from 'lucide-react'
import { Popover } from '../components/Popover'
import type { AttachmentState } from './attachmentStore'
import { AttachmentImage } from './CardCover'
import './attachments.css'

export interface CoverPickerProps {
  coverPickerOpen?: boolean
  coverAnchorRef?: RefObject<HTMLButtonElement | null>
  onCoverPickerClose?: () => void
  onAddCoverImage?: () => void
}

export function CardCoverPicker({ boardId, cardId, anchorRef, state, editable, onClose, onChoose, onRetry, onAddImage }: {
  boardId: string; cardId: string; anchorRef: RefObject<HTMLButtonElement | null>
  state: AttachmentState; editable: boolean; onClose: () => void
  onChoose: (id: string | null) => void; onRetry: () => void; onAddImage?: () => void
}) {
  const focusRef = useRef<HTMLDivElement>(null)
  useEffect(() => { focusRef.current?.focus() }, [])
  const images = state.data?.attachments.filter(file => file.isImage) ?? []
  const busy = state.loading || state.pending
  const blocked = !editable || busy || state.needsRefresh
  const selected = state.data?.coverAttachment?.id

  return <Popover title="Ảnh bìa" anchorRef={anchorRef} align="end" onClose={onClose}>
    <div ref={focusRef} tabIndex={-1} className="cover-picker" aria-label="Chọn ảnh bìa từ file đính kèm" aria-busy={busy}>
      <p className="attachment-note">Chọn một ảnh đã đính kèm cho thẻ.</p>
      {!editable && <p className="attachment-note">Bạn chỉ có quyền xem ảnh bìa.</p>}
      {state.loading && <p role="status" className="attachment-note">Đang tải ảnh đính kèm…</p>}
      {state.pending && <p role="status" className="attachment-note">Đang cập nhật…</p>}
      {state.error && <div role="alert" className="attachment-error">
        <p>{state.error}</p>
        {!state.forbidden && <button type="button" className="attachment-button attachment-button--quiet" disabled={busy} onClick={onRetry}>Thử lại</button>}
      </div>}
      {images.length > 0 && <div className="cover-picker__grid" role="group" aria-label="Ảnh đã đính kèm">
        {images.map(file => <button key={file.id} type="button" className="cover-picker__option"
          aria-label={`Đặt ${file.filename} làm ảnh bìa`} aria-pressed={selected === file.id}
          disabled={blocked || selected === file.id} onClick={() => onChoose(file.id)}>
          <span className="cover-picker__image"><AttachmentImage boardId={boardId} cardId={cardId}
            image={file} alt={`Xem trước ${file.filename}`} retryable={false} /></span>
          <span className="cover-picker__filename">{file.filename}</span>
          {selected === file.id && <span className="cover-picker__selected"><Check size={13} aria-hidden="true" />Ảnh bìa hiện tại</span>}
        </button>)}
      </div>}
      {!busy && !state.error && state.data && images.length === 0 && <div className="cover-picker__empty">
        <ImagePlus size={28} aria-hidden="true" /><p>Chưa có ảnh đính kèm.</p>
        {editable && onAddImage && <button type="button" className="attachment-button attachment-button--primary" onClick={onAddImage}>Đính kèm ảnh</button>}
      </div>}
      {selected && <button type="button" className="attachment-button attachment-button--quiet cover-picker__remove"
        disabled={blocked} onClick={() => onChoose(null)}><X size={15} aria-hidden="true" />Gỡ ảnh bìa</button>}
    </div>
  </Popover>
}
