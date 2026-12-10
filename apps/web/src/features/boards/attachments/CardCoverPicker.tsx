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
}

const colors = [
  ['Xanh lá', '#388b58'], ['Vàng', '#d3a42d'], ['Cam', '#c86b38'], ['Đỏ', '#bd505c'], ['Tím', '#8058a3'],
  ['Xanh dương', '#4271ba'], ['Xanh ngọc', '#328390'], ['Ô liu', '#7a8538'], ['Hồng', '#a74e82'], ['Xám', '#616c7e'],
] as const

export function CardCoverPicker({ boardId, cardId, anchorRef, state, editable, onClose, onChoose, onColor, onRetry, onAddImage, onDropImage, validation }: {
  boardId: string; cardId: string; anchorRef: RefObject<HTMLButtonElement | null>
  state: AttachmentState; editable: boolean; onClose: () => void
  onChoose: (id: string | null) => void; onRetry: () => void; onAddImage?: () => void
  onColor: (color: string) => void
  onDropImage?: (file: File) => void
  validation?: string
}) {
  const focusRef = useRef<HTMLDivElement>(null)
  useEffect(() => { focusRef.current?.focus({ preventScroll: true }) }, [])
  const images = state.data?.attachments.filter(file => file.isImage) ?? []
  const busy = state.loading || state.pending
  const blocked = !editable || busy || state.needsRefresh
  const selected = state.data?.coverAttachment?.id

  return <Popover title="Ảnh bìa" anchorRef={anchorRef} align="end" onClose={onClose}>
    <div ref={focusRef} tabIndex={-1} className="cover-picker" aria-label="Chọn ảnh bìa" aria-busy={busy}
      onDragOver={event => { if (!blocked && onDropImage) event.preventDefault() }}
      onDrop={event => {
        if (blocked || !onDropImage) return
        event.preventDefault()
        const files = event.dataTransfer.files
        if (files.length === 1) onDropImage(files[0])
      }}>
      <div role="group" aria-label="Màu bìa" className="space-y-2">
        <h4 className="text-sm font-semibold">Màu bìa</h4>
        <div className="cover-picker__colors">
          {colors.map(([name, color]) => <button key={color} type="button" className="cover-picker__swatch"
            aria-label={name} title={name} style={{ backgroundColor: color }}
            aria-pressed={state.data?.coverColor === color} disabled={blocked || !state.data}
            onClick={() => { if (state.data?.coverColor !== color) onColor(color) }}>
            {state.data?.coverColor === color && <Check size={17} aria-hidden="true" />}
          </button>)}
        </div>
      </div>
      {!editable && <p className="attachment-note">Bạn chỉ có quyền xem ảnh bìa.</p>}
      {validation && <p role="alert" className="attachment-error">{validation}</p>}
      {state.errorKind === 'cover-upload' && state.progress !== null && state.pending &&
        <progress aria-label="Tiến trình tải ảnh bìa" max={100} value={state.progress} />}
      {selected && !images.some(image => image.id === selected) && <p className="attachment-note">Ảnh bìa hiện tại</p>}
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
      {state.data && <div className="cover-picker__empty">
        {!selected && images.length === 0 && <><ImagePlus size={28} aria-hidden="true" /><p>Chưa có ảnh đính kèm.</p></>}
        {editable && onAddImage && <button type="button" className="attachment-button attachment-button--primary" disabled={blocked} onClick={onAddImage}>Đính kèm ảnh</button>}
      </div>}
      {(selected || state.data?.coverColor) && <button type="button" className="board-tool-button cover-picker__remove"
        disabled={blocked} onClick={() => onChoose(null)}><X size={15} aria-hidden="true" />{selected ? 'Gỡ ảnh bìa' : 'Gỡ màu bìa'}</button>}
    </div>
  </Popover>
}
