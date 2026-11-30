import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AlertCircle, Check, Download, FileText, ImagePlus, MoreHorizontal, Paperclip, Trash2 } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import { ApiError } from '../../../api'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { ATTACHMENT_MIMES, isAttachmentImage, validateAttachment } from './attachment'
import { getAttachmentUrl } from './attachmentUrls'
import { canEditAttachments, canReadAttachments } from './attachmentPermissions'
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
  return <AttachmentsContent key={`${props.board.id}:${props.card.id}:${session}`} {...props} showAttachments={open} onOpenChange={onOpenChange} />
}
function AttachmentsContent({ board, card, onSaved, showAttachments, onOpenChange, filePickerRequest = 0, onFilePickerHandled,
  coverPickerOpen, coverAnchorRef, onCoverPickerClose, onAddCoverImage, uploadKind = 'file' }: {
  board: Board; card: BoardCardItem; onSaved: () => void; showAttachments: boolean; onOpenChange?: (open: boolean) => void
} & AttachmentActions) {
  const state = useAttachmentStore(store => store.cards[card.id] ?? initialAttachmentState)
  const currentBoard = useBoardStore(store => store.getBoardById(board.id))
  const archive = useArchiveStore(store => store.boards[board.id])
  // Subscribe to role/archive changes as well as enforcing them at the state boundary.
  const canEdit = canBoard(normalizeBoardRole(board.role), 'card:update')
    && !!currentBoard && !archive?.pending && canEditAttachments(board.id, card.id) && !state.forbidden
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
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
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
    if (previousCanEdit.current && !canEdit) {
      useAttachmentStore.getState().cancel(card.id)
      setConfirmation(null); setOpenMenuId(null); setPickerOpen(false)
      onCoverPickerClose?.()
    }
    previousCanEdit.current = canEdit
  }, [canEdit, card.id, onCoverPickerClose])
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
    if (downloadLock.current || state.forbidden || downloadDenied || !canReadAttachments(board.id, card.id)) return
    downloadLock.current = true
    setDownloading(id); setValidation('')
    const controller = new AbortController()
    downloadController.current = controller
    const started = attachmentSessionRevision()
    try {
      const { url } = await getAttachmentUrl(card.id, id, true, controller.signal)
      if (controller.signal.aborted || !active.current || started !== attachmentSessionRevision() || !canReadAttachments(board.id, card.id)) return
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
  const deleteBlocked = state.pending || state.needsRefresh
  const loadingInitial = !state.data && (state.loading || state === initialAttachmentState)
  const buttonClass = 'attachment-button attachment-button--quiet'
  const visibleAttachments = state.data?.attachments.filter(file => file.id !== state.data?.coverAttachment?.id) ?? []
  const attachmentError = coverPickerOpen && state.errorKind === 'color' ? '' : state.error
  const shouldShowSection = showAttachments || pickerOpen
    || visibleAttachments.length > 0 || state.pending || !!attachmentError || !!validation
  return <>
    {shouldShowSection && <section id="card-attachments" tabIndex={-1} aria-label="Tệp đính kèm" className="card-attachments">
      <header className="card-attachments__header">
        <h3><Paperclip size={18} aria-hidden="true" />Tệp đính kèm</h3>
        {canEdit && <button type="button" className="attachment-button attachment-button--add"
          onClick={() => { setValidation(''); setPickerOpen(value => !value) }}>
          Thêm
        </button>}
      </header>
      <div id="card-attachment-content" className="attachment-content" aria-busy={busy || loadingInitial}
        data-dragging={dragging && !busy && !state.needsRefresh}
        onDragOver={event => { if (canEdit) event.preventDefault() }}
        onDragEnter={() => { if (canEdit) setDragging(true) }}
        onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
        onDropCapture={() => setDragging(false)}
        onDrop={event => {
          if (!canEdit) return
          event.preventDefault()
          if (event.dataTransfer.files.length !== 1) { setValidation('Vui lòng chọn một file mỗi lần.'); return }
          setPickerOpen(false)
          void upload(event.dataTransfer.files[0])
        }}>
      {isMockMode() && <p className="attachment-note">Chế độ demo: file được lưu trong trình duyệt, chưa gửi đến máy chủ.</p>}
      {canEdit && <input ref={inputRef} id={`attachment-file-${card.id}`} type="file"
        accept={(uploadKind === 'image' ? ATTACHMENT_MIMES.filter(isAttachmentImage) : ATTACHMENT_MIMES).join(',')} disabled={busy || state.needsRefresh}
        aria-label={uploadKind === 'image' ? 'Chọn hoặc kéo thả một ảnh (tối đa 10MB)' : 'Chọn hoặc kéo thả một file (tối đa 10MB)'}
        className="attachment-sr-only" tabIndex={-1} onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) {
            setPickerOpen(false)
            void upload(file)
          }
        }} />}
      {canEdit && pickerOpen && (
        <div role="dialog" aria-label="Đính kèm" className="attachment-dropzone">
          <div className="attachment-dropzone__copy">
            <p className="attachment-dropzone__title">Đính kèm tệp từ máy tính của bạn</p>
            <p className="attachment-note">
              {uploadKind === 'image' ? 'Bạn cũng có thể kéo thả ảnh PNG, JPEG (tối đa 10MB).' : 'Bạn cũng có thể kéo thả tệp PDF, PNG, JPEG (tối đa 10MB).'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button ref={chooseButtonRef} type="button" className="attachment-button attachment-button--primary" disabled={busy || state.needsRefresh}
              onClick={() => { setValidation(''); inputRef.current?.click() }}>
              Chọn tệp
            </button>
            <button type="button" className="attachment-button attachment-button--quiet"
              onClick={() => { setPickerOpen(false); onOpenChange?.(false) }}>
              Đóng
            </button>
          </div>
        </div>
      )}
    {loadingInitial && <div role="status" className="attachment-loading"><span className="attachment-loading__tile" aria-hidden="true" /><p>Đang tải đính kèm…</p></div>}
    {state.pending && <div role="status" aria-live="polite" className="attachment-progress">
      <p>{state.progress === null ? 'Đang xử lý…' : state.progress < 100 ? `Đang tải lên ${state.progress}%` : 'Đã truyền file, đang chờ máy chủ xác nhận…'}</p>
      <progress aria-label="Tiến trình tải file" max={100} {...(state.progress === null ? {} : { value: state.progress })} />
    </div>}
    {(validation || attachmentError) && <div role="alert" className="attachment-error">
      <AlertCircle size={18} aria-hidden="true" /><p>{validation || attachmentError}</p>
      {attachmentError && !state.forbidden && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
        setValidation('')
        void useAttachmentStore.getState().load(board.id, card.id)
      }}>Thử lại</button>}
    </div>}
    {state.data && visibleAttachments.length === 0 && <p className="attachment-empty"><Paperclip size={16} aria-hidden="true" />Chưa có file đính kèm.</p>}
    <ul className="attachment-list">
      {visibleAttachments.map(file => <li key={file.id} className="attachment-row">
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
        </div>
        <div className="attachment-row__menu-wrap">
          <button type="button" className="attachment-button attachment-button--quiet attachment-row__more"
            aria-label={`Tùy chọn cho ${file.filename}`} aria-haspopup="menu" aria-expanded={openMenuId === file.id}
            onClick={() => setOpenMenuId(value => value === file.id ? null : file.id)}>
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
          {openMenuId === file.id && <div role="menu" className="attachment-menu">
            <button type="button" role="menuitem" className="attachment-menu__item" disabled={!!downloading || state.forbidden || downloadDenied}
              onClick={() => { setOpenMenuId(null); void download(file.id, file.filename) }}>
              <Download size={14} aria-hidden="true" />{downloading === file.id ? 'Đang tải…' : 'Tải xuống'}
            </button>
            {canEdit && isAttachmentImage(file.mimeType) && state.data?.coverAttachment?.id !== file.id && (
              <button type="button" role="menuitem" className="attachment-menu__item" disabled={busy || state.needsRefresh}
                onClick={() => { setOpenMenuId(null); void change('cover', file.id) }}>
                <ImagePlus size={14} aria-hidden="true" />Đặt làm ảnh bìa
              </button>
            )}
            {canEdit && (
              <button type="button" role="menuitem" className="attachment-menu__item attachment-menu__item--danger"
                aria-label={`Xóa ${file.filename}`} disabled={deleteBlocked}
                onClick={() => { setOpenMenuId(null); setConfirmation(file.id) }}>
                <Trash2 size={14} aria-hidden="true" />Xóa
              </button>
            )}
          </div>}
        </div>
        {confirmation === file.id && canEdit && <div role="group" aria-label={`Xác nhận xóa ${file.filename}`} className="attachment-confirmation">
          <p>Xóa file này? {state.data?.coverAttachment?.id === file.id ? 'Ảnh bìa cũng sẽ được gỡ.' : ''}</p>
          <div className="attachment-confirmation__actions"><button type="button" autoFocus className={buttonClass} disabled={state.pending} onClick={() => setConfirmation(null)}>Hủy</button>
          <button type="button" className={`${buttonClass} attachment-button--danger`} disabled={deleteBlocked} onClick={() => void change('delete', file.id)}>Xác nhận xóa</button></div>
        </div>}
      </li>)}
    </ul>
  </div>
  </section>}
  {coverPickerOpen && coverAnchorRef && onCoverPickerClose && <CardCoverPicker boardId={board.id} cardId={card.id}
    anchorRef={coverAnchorRef} state={state} editable={canEdit} onClose={onCoverPickerClose}
    onChoose={id => void change('cover', id)}
    onColor={color => { void useAttachmentStore.getState().mutate(board.id, card.id, { kind: 'color', color }) }}
    onRetry={() => { void useAttachmentStore.getState().load(board.id, card.id) }}
    onAddImage={onAddCoverImage} />}
  </>
}
