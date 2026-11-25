import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AlertCircle, Check, ChevronDown, Download, FileText, ImagePlus, Paperclip, Trash2, UploadCloud, X } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import { ApiError } from '../../../api'
import { ATTACHMENT_MIMES, isAttachmentImage, validateAttachment } from './attachment'
import { getAttachmentUrl } from './attachmentUrls'
import { canEditAttachments } from './attachmentPermissions'
import { useArchiveStore } from '../archive/archiveStore'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'
import { initialAttachmentState, useAttachmentStore } from './attachmentStore'
import { AttachmentImage } from './CardCover'
import { CardCoverPicker } from './CardCoverPicker'
import type { CoverPickerProps } from './CardCoverPicker'
import './attachments.css'

type AttachmentActions = CoverPickerProps & { filePickerRequest?: number; onFilePickerHandled?: () => void; uploadKind?: 'file' | 'image' }

export function CardAttachments({ open = true, onOpenChange, ...props }: {
  board: Board; card: BoardCardItem; onSaved: () => void; open?: boolean; onOpenChange?: (open: boolean) => void
} & AttachmentActions) {
  const session = useSyncExternalStore(subscribeAttachmentSession, attachmentSessionRevision)
  return <section id="card-attachments" tabIndex={-1} aria-label="Đính kèm và ảnh bìa" className="card-attachments">
    <header className="card-attachments__header">
      <h3><Paperclip size={18} aria-hidden="true" />Đính kèm và ảnh bìa</h3>
      {onOpenChange && <button type="button" aria-expanded={open} aria-controls="card-attachment-content"
        aria-label={open ? 'Thu gọn đính kèm' : 'Xem file đính kèm'}
        className="attachment-button attachment-button--quiet attachment-disclosure" onClick={() => onOpenChange(!open)}>
        {open ? 'Thu gọn' : 'Xem file đính kèm'}<ChevronDown size={16} aria-hidden="true" />
      </button>}
    </header>
    {(open || props.coverPickerOpen) && <AttachmentsContent key={`${props.board.id}:${props.card.id}:${session}`} {...props} showAttachments={open} />}
  </section>
}
function AttachmentsContent({ board, card, onSaved, showAttachments, filePickerRequest = 0, onFilePickerHandled,
  coverPickerOpen, coverAnchorRef, onCoverPickerClose, onAddCoverImage, uploadKind = 'file' }: {
  board: Board; card: BoardCardItem; onSaved: () => void; showAttachments: boolean
} & AttachmentActions) {
  const state = useAttachmentStore(store => store.cards[card.id] ?? initialAttachmentState)
  const currentBoard = useBoardStore(store => store.getBoardById(board.id))
  const archive = useArchiveStore(store => store.boards[board.id])
  // Subscribe to role/archive changes as well as enforcing them at the state boundary.
  const canEdit = !!currentBoard && !archive?.pending && canEditAttachments(board.id, card.id) && !state.forbidden
  const previousCanEdit = useRef(canEdit)
  const inputRef = useRef<HTMLInputElement>(null)
  const chooseButtonRef = useRef<HTMLButtonElement>(null)
  const handledPickerRequest = useRef(0)
  const active = useRef(true)
  const downloadController = useRef<AbortController | null>(null)
  const [validation, setValidation] = useState('')
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const downloadLock = useRef(false)
  const [downloadDenied, setDownloadDenied] = useState(false)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    active.current = true
    void useAttachmentStore.getState().load(board.id, card.id)
    return () => {
      active.current = false
      useAttachmentStore.getState().cancel(card.id)
      downloadController.current?.abort()
    }
  }, [board.id, card.id])
  useEffect(() => {
    if (previousCanEdit.current && !canEdit) { useAttachmentStore.getState().cancel(card.id); setConfirmation(null) }
    previousCanEdit.current = canEdit
  }, [canEdit, card.id])
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const stopCancel = (event: Event) => event.stopPropagation()
    input.addEventListener('cancel', stopCancel)
    return () => input.removeEventListener('cancel', stopCancel)
  }, [showAttachments, canEdit])
  useEffect(() => {
    if (!filePickerRequest || handledPickerRequest.current === filePickerRequest || state.loading || (!state.data && !state.error)) return
    handledPickerRequest.current = filePickerRequest
    if (showAttachments && canEdit && !state.pending && !state.needsRefresh) {
      chooseButtonRef.current?.focus()
      chooseButtonRef.current?.click()
    }
    onFilePickerHandled?.()
  }, [filePickerRequest, showAttachments, canEdit, state.loading, state.pending, state.needsRefresh, state.data, state.error, onFilePickerHandled])
  const upload = async (file: File) => {
    if (!canEdit || state.loading || state.pending || state.needsRefresh) return
    const error = uploadKind === 'image' && !isAttachmentImage(file.type)
      ? 'Ảnh bìa chỉ hỗ trợ file PNG hoặc JPEG.' : validateAttachment(file)
    setValidation(error ?? '')
    if (error) return
    await useAttachmentStore.getState().mutate(board.id, card.id, { kind: 'upload', file }, () => { if (active.current) onSaved() })
  }
  const change = async (kind: 'delete' | 'cover', id: string | null) => {
    if (!canEdit) return
    const success = await useAttachmentStore.getState().mutate(board.id, card.id,
      kind === 'delete' ? { kind, attachmentId: id! } : { kind, attachmentId: id }, () => { if (active.current) onSaved() })
    if (success && active.current) setConfirmation(null)
  }
  const download = async (id: string, name: string) => {
    if (downloadLock.current || state.forbidden || downloadDenied) return
    downloadLock.current = true
    setDownloading(id); setValidation('')
    const controller = new AbortController()
    downloadController.current = controller
    const started = attachmentSessionRevision()
    try {
      const { url } = await getAttachmentUrl(card.id, id, true, controller.signal)
      if (controller.signal.aborted || !active.current || started !== attachmentSessionRevision()) return
      const link = document.createElement('a')
      link.href = url; link.download = name; link.target = '_blank'; link.rel = 'noopener noreferrer'
      document.body.append(link); link.click(); link.remove()
    } catch (error) {
      if (active.current && !controller.signal.aborted && started === attachmentSessionRevision()) {
        if (error instanceof ApiError && error.status === 403) {
          setDownloadDenied(true)
          useAttachmentStore.getState().deny(card.id)
        }
        setValidation(error instanceof Error ? error.message : 'Không thể tải file. Vui lòng thử lại.')
      }
    } finally { downloadLock.current = false; if (active.current) setDownloading(null) }
  }
  const busy = state.pending || state.loading
  const buttonClass = 'attachment-button attachment-button--quiet'
  return <>
    {showAttachments && <div id="card-attachment-content" className="attachment-content" aria-busy={busy}>
    {isMockMode() && <p className="attachment-note">Chế độ demo: file được lưu trong trình duyệt, chưa gửi đến máy chủ.</p>}
    {canEdit && <div onDragOver={event => { event.preventDefault() }}
      onDragEnter={() => setDragging(true)}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDropCapture={() => setDragging(false)}
      onDrop={event => {
      event.preventDefault()
      if (event.dataTransfer.files.length !== 1) { setValidation('Vui lòng chọn một file mỗi lần.'); return }
      void upload(event.dataTransfer.files[0])
    }} className="attachment-dropzone" data-dragging={dragging && !busy && !state.needsRefresh} data-disabled={busy || state.needsRefresh}>
      <span className="attachment-dropzone__icon"><UploadCloud size={24} strokeWidth={1.6} aria-hidden="true" /></span>
      <div className="attachment-dropzone__copy">
        <p className="attachment-dropzone__title">{uploadKind === 'image' ? 'Kéo thả ảnh vào đây' : 'Kéo thả file vào đây'}</p>
        <p id={`attachment-formats-${card.id}`} className="attachment-note">{uploadKind === 'image' ? 'PNG, JPEG. Tối đa 10MB mỗi ảnh.' : 'PDF, PNG, JPEG. Tối đa 10MB mỗi file.'}</p>
        <label htmlFor={`attachment-file-${card.id}`} className="attachment-sr-only">{uploadKind === 'image' ? 'Chọn hoặc kéo thả một ảnh (tối đa 10MB)' : 'Chọn hoặc kéo thả một file (tối đa 10MB)'}</label>
      </div>
      <button ref={chooseButtonRef} type="button" className="attachment-button attachment-button--primary" disabled={busy || state.needsRefresh}
        onClick={() => { setValidation(''); inputRef.current?.click() }}>{uploadKind === 'image' ? 'Chọn ảnh' : 'Chọn file'}</button>
      <input ref={inputRef} id={`attachment-file-${card.id}`} type="file"
        accept={(uploadKind === 'image' ? ATTACHMENT_MIMES.filter(isAttachmentImage) : ATTACHMENT_MIMES).join(',')} disabled={busy || state.needsRefresh}
        aria-describedby={`attachment-formats-${card.id}`} className="attachment-sr-only" tabIndex={-1} onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }} />
    </div>}
    {state.loading && <div role="status" className="attachment-loading"><span className="attachment-loading__tile" aria-hidden="true" /><p>Đang tải đính kèm…</p></div>}
    {state.pending && <div role="status" aria-live="polite" className="attachment-progress">
      <p>{state.progress === null ? 'Đang xử lý…' : state.progress < 100 ? `Đang tải lên ${state.progress}%` : 'Đã truyền file, đang chờ máy chủ xác nhận…'}</p>
      <progress aria-label="Tiến trình tải file" max={100} {...(state.progress === null ? {} : { value: state.progress })} />
    </div>}
    {(validation || state.error) && <div role="alert" className="attachment-error">
      <AlertCircle size={18} aria-hidden="true" /><p>{validation || state.error}</p>
      {state.error && !state.forbidden && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
        setValidation('')
        void useAttachmentStore.getState().load(board.id, card.id)
      }}>Thử lại</button>}
    </div>}
    {!state.loading && state.data?.attachments.length === 0 && <p className="attachment-empty"><Paperclip size={16} aria-hidden="true" />Chưa có file đính kèm.</p>}
    <ul className="attachment-list">
      {state.data?.attachments.map(file => <li key={file.id} className="attachment-row">
        <div className="attachment-row__preview">
          {file.isImage ? <AttachmentImage boardId={board.id} cardId={card.id} image={file} alt={`Xem trước ${file.filename}`} />
            : <FileText size={30} strokeWidth={1.4} aria-hidden="true" />}
        </div>
        <div className="attachment-row__body">
        <div className="attachment-row__heading"><p className="attachment-row__name">{file.filename}</p>{state.data?.coverAttachment?.id === file.id && <span className="attachment-cover-badge"><Check size={12} aria-hidden="true" />Ảnh bìa</span>}</div>
        <div className="attachment-row__meta">
          <span>{new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(file.sizeBytes / 1024)} KB</span>
          <span>{file.uploadedBy.name}</span>
          <time dateTime={file.createdAt}>{new Date(file.createdAt).toLocaleString('vi-VN')}</time>
        </div>
        <div className="attachment-row__actions">
          <button type="button" className={buttonClass} disabled={!!downloading || state.forbidden || downloadDenied} onClick={() => void download(file.id, file.filename)}><Download size={15} aria-hidden="true" />{downloading === file.id ? 'Đang tải…' : 'Tải xuống'}</button>
          {state.data?.coverAttachment?.id === file.id && <button type="button" className={buttonClass} disabled={!canEdit || busy || state.needsRefresh} onClick={() => void change('cover', null)}><X size={15} aria-hidden="true" />Gỡ ảnh bìa</button>}
          {canEdit && <>
            {isAttachmentImage(file.mimeType) && state.data?.coverAttachment?.id !== file.id && <button type="button" className={buttonClass} disabled={busy || state.needsRefresh} onClick={() => void change('cover', file.id)}><ImagePlus size={15} aria-hidden="true" />Đặt làm ảnh bìa</button>}
            <button type="button" className={`${buttonClass} attachment-button--danger`} aria-label={`Xóa ${file.filename}`} disabled={busy || state.needsRefresh} onClick={() => setConfirmation(file.id)}><Trash2 size={15} aria-hidden="true" />Xóa</button>
          </>}
        </div>
        </div>
        {confirmation === file.id && canEdit && <div role="group" aria-label={`Xác nhận xóa ${file.filename}`} className="attachment-confirmation">
          <p>Xóa file này? {state.data?.coverAttachment?.id === file.id ? 'Ảnh bìa cũng sẽ được gỡ.' : ''}</p>
          <div className="attachment-confirmation__actions"><button type="button" autoFocus className={buttonClass} disabled={busy} onClick={() => setConfirmation(null)}>Hủy</button>
          <button type="button" className={`${buttonClass} attachment-button--danger`} disabled={busy || state.needsRefresh} onClick={() => void change('delete', file.id)}>Xác nhận xóa</button></div>
        </div>}
      </li>)}
    </ul>
  </div>}
  {coverPickerOpen && coverAnchorRef && onCoverPickerClose && <CardCoverPicker boardId={board.id} cardId={card.id}
    anchorRef={coverAnchorRef} state={state} editable={canEdit} onClose={onCoverPickerClose}
    onChoose={id => void change('cover', id)} onRetry={() => { void useAttachmentStore.getState().load(board.id, card.id) }}
    onAddImage={onAddCoverImage} />}
  </>
}
