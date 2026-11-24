import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Board, BoardCardItem } from '../types/board.types'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import { ApiError } from '../../../api'
import { ATTACHMENT_MIMES, isAttachmentImage, validateAttachment } from './attachment'
import { attachmentApi } from './attachmentApi'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'
import { initialAttachmentState, useAttachmentStore } from './attachmentStore'
import { AttachmentImage } from './CardCover'

export function CardAttachments({ open = true, onOpenChange, ...props }: {
  board: Board; card: BoardCardItem; onSaved: () => void; open?: boolean; onOpenChange?: (open: boolean) => void
}) {
  const session = useSyncExternalStore(subscribeAttachmentSession, attachmentSessionRevision)
  return <section id="card-attachments" tabIndex={-1} aria-label="Đính kèm và ảnh bìa" className="space-y-3 outline-none">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Đính kèm và ảnh bìa</h3>
      {onOpenChange && <button type="button" aria-expanded={open} aria-controls="card-attachment-content" className="rounded border px-2 py-1 text-sm" onClick={() => onOpenChange(!open)}>{open ? 'Thu gọn đính kèm' : 'Xem file đính kèm'}</button>}
    </header>
    {open && <AttachmentsContent key={`${props.board.id}:${props.card.id}:${session}`} {...props} />}
  </section>
}
function AttachmentsContent({ board, card, onSaved }: { board: Board; card: BoardCardItem; onSaved: () => void }) {
  const state = useAttachmentStore(store => store.cards[card.id] ?? initialAttachmentState)
  const role = useBoardStore(store => store.getBoardById(board.id)?.role)
  const canEdit = canBoard(normalizeBoardRole(role), 'card:update') && !state.forbidden
  const previousCanEdit = useRef(canEdit)
  const inputRef = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const downloadController = useRef<AbortController | null>(null)
  const [failedFile, setFailedFile] = useState<File | null>(null)
  const [validation, setValidation] = useState('')
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const downloadLock = useRef(false)
  const [downloadDenied, setDownloadDenied] = useState(false)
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
    if (previousCanEdit.current && !canEdit) { useAttachmentStore.getState().cancel(card.id); setConfirmation(null); setFailedFile(null) }
    previousCanEdit.current = canEdit
  }, [canEdit, card.id])
  const upload = async (file: File) => {
    if (!canEdit || state.loading || state.pending) return
    const error = validateAttachment(file)
    setValidation(error ?? '')
    if (error) return
    setFailedFile(file)
    const success = await useAttachmentStore.getState().mutate(board.id, card.id, (api, signal, progress) => api.upload(card.id, file, signal, progress))
    if (success && active.current) { setFailedFile(null); onSaved() }
  }
  const change = async (kind: 'delete' | 'cover', id: string | null) => {
    if (!canEdit) return
    const success = await useAttachmentStore.getState().mutate(board.id, card.id, (api, signal) => kind === 'delete' ? api.delete(card.id, id!, signal) : api.setCover(card.id, id, signal))
    if (success && active.current) { setConfirmation(null); onSaved() }
  }
  const download = async (id: string, name: string) => {
    if (downloadLock.current || state.forbidden || downloadDenied) return
    downloadLock.current = true
    setDownloading(id); setValidation('')
    const controller = new AbortController()
    downloadController.current = controller
    const started = attachmentSessionRevision()
    try {
      const url = await attachmentApi().download(card.id, id, controller.signal)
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
  const buttonClass = 'rounded border px-2 py-1 text-sm disabled:opacity-50 disabled:cursor-not-allowed'
  return <div id="card-attachment-content" className="space-y-3" aria-busy={busy}>
    {isMockMode() && <p className="text-xs text-[var(--clr-text-muted)]">Chế độ demo: file được lưu trong trình duyệt, chưa gửi đến máy chủ.</p>}
    {canEdit && <div onDragOver={event => { event.preventDefault() }} onDrop={event => {
      event.preventDefault()
      if (event.dataTransfer.files.length !== 1) { setValidation('Vui lòng chọn một file mỗi lần.'); return }
      void upload(event.dataTransfer.files[0])
    }} className="rounded-lg border border-dashed p-3" style={{ borderColor: 'var(--clr-border)' }}>
      <label htmlFor={`attachment-file-${card.id}`} className="block text-sm">Chọn hoặc kéo thả một file (tối đa 10MB)</label>
      <p id={`attachment-formats-${card.id}`} className="my-1 text-xs text-[var(--clr-text-muted)]">JPEG, PNG, WebP, GIF, PDF, TXT, CSV, ZIP, Word, Excel.</p>
      <input ref={inputRef} id={`attachment-file-${card.id}`} type="file" accept={ATTACHMENT_MIMES.join(',')} disabled={busy}
        aria-describedby={`attachment-formats-${card.id}`} className="block w-full text-sm" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }} />
    </div>}
    {state.loading && <p role="status">Đang tải đính kèm…</p>}
    {state.pending && <div role="status" aria-live="polite">
      <p>{state.progress === null ? 'Đang xử lý…' : state.progress < 100 ? `Đang tải lên ${state.progress}%` : 'Đã truyền file, đang chờ máy chủ xác nhận…'}</p>
      <progress aria-label="Tiến trình tải file" max={100} {...(state.progress === null ? {} : { value: state.progress })} />
    </div>}
    {(validation || state.error) && <div role="alert" className="space-y-2 text-sm text-rose-400">
      <p>{validation || state.error}</p>
      {state.error && !state.forbidden && <button type="button" className={buttonClass} disabled={busy} onClick={() => {
        setValidation('')
        if (failedFile && canEdit) void upload(failedFile)
        else void useAttachmentStore.getState().load(board.id, card.id)
      }}>Thử lại</button>}
    </div>}
    {!state.loading && state.data?.attachments.length === 0 && <p className="text-sm text-[var(--clr-text-muted)]">Chưa có file đính kèm.</p>}
    {state.data?.cover && <button type="button" className={buttonClass} disabled={!canEdit || busy} onClick={() => void change('cover', null)}>Gỡ ảnh bìa</button>}
    <ul className="space-y-3">
      {state.data?.attachments.map(file => <li key={file.id} className="rounded-lg border p-3 space-y-2 [overflow-wrap:anywhere]" style={{ borderColor: 'var(--clr-border)' }}>
        {file.thumbnail && <AttachmentImage boardId={board.id} cardId={card.id} image={file.thumbnail} alt={`Xem trước ${file.name}`} />}
        <p className="font-medium">{file.name}{state.data?.cover?.attachmentId === file.id && <span className="ml-2 text-xs">Ảnh bìa</span>}</p>
        <p className="text-xs text-[var(--clr-text-muted)]">{new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(file.size / 1024)} KB · {file.uploadedBy.name} · <time dateTime={file.createdAt}>{new Date(file.createdAt).toLocaleString('vi-VN')}</time></p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={!!downloading || state.forbidden || downloadDenied} onClick={() => void download(file.id, file.name)}>{downloading === file.id ? 'Đang tải…' : 'Tải xuống'}</button>
          {canEdit && <>
            {isAttachmentImage(file.mimeType) && state.data?.cover?.attachmentId !== file.id && <button type="button" className={buttonClass} disabled={busy} onClick={() => void change('cover', file.id)}>Đặt làm ảnh bìa</button>}
            <button type="button" className={buttonClass} disabled={busy} onClick={() => setConfirmation(file.id)}>Xóa {file.name}</button>
          </>}
        </div>
        {confirmation === file.id && canEdit && <div role="group" aria-label={`Xác nhận xóa ${file.name}`} className="space-y-2">
          <p>Xóa file này? {state.data?.cover?.attachmentId === file.id ? 'Ảnh bìa cũng sẽ được gỡ.' : ''}</p>
          <button type="button" autoFocus className={buttonClass} disabled={busy} onClick={() => setConfirmation(null)}>Hủy</button>{' '}
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void change('delete', file.id)}>Xác nhận xóa</button>
        </div>}
      </li>)}
    </ul>
  </div>
}
