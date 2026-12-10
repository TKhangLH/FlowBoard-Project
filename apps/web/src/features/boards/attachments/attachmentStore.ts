import { create } from 'zustand'
import { ApiError } from '../../../api'
import { useBoardStore } from '../stores/useBoardStore'
import { attachmentApi } from './attachmentApi'
import { attachmentSnapshotSchema, type AttachmentMutation, type AttachmentSnapshot } from './attachment'
import { attachmentSessionRevision, subscribeAttachmentSession } from './attachmentSession'
import { canEditAttachments, canReadAttachments } from './attachmentPermissions'
import { confirmCover } from './attachmentCoverState'
import { invalidateAttachmentUrls } from './attachmentUrls'
import { refreshBoardCovers } from './coverData'

export interface AttachmentState {
  data?: AttachmentSnapshot
  loading: boolean
  pending: boolean
  progress: number | null
  error: string
  errorKind?: AttachmentMutation['kind']
  forbidden: boolean
  needsRefresh: boolean
}
export const initialAttachmentState: AttachmentState = {
  loading: false, pending: false, progress: null, error: '', forbidden: false, needsRefresh: false,
}
interface AttachmentStore {
  cards: Record<string, AttachmentState>
  load(boardId: string, cardId: string): Promise<boolean>
  refreshAfterEvent(boardId: string, cardId: string): void
  mutate(boardId: string, cardId: string, operation: AttachmentMutation, onWritten?: () => void): Promise<boolean>
  cancel(cardId: string): void
  deny(cardId: string): void
}
const controllers = new Map<string, AbortController>()
const queuedRefreshes = new Set<string>()
function applyCover(boardId: string, result: AttachmentSnapshot) {
  confirmCover(result.cardId, result.coverAttachment, result.coverColor ?? null)
  useBoardStore.setState(state => {
    const board = state.boards.find(item => item.id === boardId)
    const list = board?.lists.find(item => item.cards.some(card => card.id === result.cardId))
    const card = list?.cards.find(item => item.id === result.cardId)
    if (!board || !list || !card) return state
    const sameCover = result.coverAttachment ? card.coverAttachment?.id === result.coverAttachment.id
      : card.coverAttachment === null
    if (sameCover && (card.coverColor ?? null) === (result.coverColor ?? null)) return state
    const nextList = { ...list, cards: list.cards.map(item => item === card
      ? { ...card, coverAttachment: result.coverAttachment,
        ...(result.coverColor || card.coverColor ? { coverColor: result.coverColor ?? null } : {}) } : item) }
    return { boards: state.boards.map(item => item === board
      ? { ...board, lists: board.lists.map(column => column === list ? nextList : column) } : item) }
  })
}
function message(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'COVER_COLOR_UNAVAILABLE') return 'Máy chủ cần cập nhật cơ sở dữ liệu để lưu màu bìa.'
    switch (error.status) {
      case 401: return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      case 403: return 'Quyền truy cập đã thay đổi hoặc tài nguyên đã lưu trữ. Hãy tải lại bảng để kiểm tra quyền.'
      case 404: return 'Thẻ hoặc file không còn tồn tại. Hãy tải lại dữ liệu.'
      case 413: return 'Kích thước file không được vượt quá 10MB.'
      case 415: return 'Chỉ hỗ trợ PDF, PNG và JPEG có nội dung hợp lệ.'
      case 422: return 'Tên, định dạng hoặc nội dung file không hợp lệ.'
      case 503: return 'Dịch vụ lưu trữ tạm thời không khả dụng.'
    }
  }
  return 'Không thể xử lý đính kèm. Vui lòng thử lại bước đọc dữ liệu.'
}
export const useAttachmentStore = create<AttachmentStore>((set, get) => {
  const update = (id: string, patch: Partial<AttachmentState>) => set(state => ({
    cards: { ...state.cards, [id]: { ...initialAttachmentState, ...state.cards[id], ...patch } },
  }))
  const run = async (boardId: string, cardId: string, operation?: AttachmentMutation, onWritten?: () => void): Promise<boolean> => {
    const previous = get().cards[cardId] ?? initialAttachmentState
    const deleteDuringRefresh = operation?.kind === 'delete' && !!previous.data
    if (previous.pending || (previous.loading && !deleteDuringRefresh)) return false
    if (!canReadAttachments(boardId, cardId)) { get().deny(cardId); return false }
    if (operation && (previous.forbidden || previous.needsRefresh || !previous.data || !canEditAttachments(boardId, cardId))) {
      update(cardId, { errorKind: operation.kind, error: previous.needsRefresh ? 'Hãy làm mới danh sách trước khi thay đổi tiếp.'
        : 'Bạn không có quyền thay đổi đính kèm.' })
      return false
    }
    if (operation?.kind === 'cover' && operation.attachmentId !== null
      && !previous.data?.attachments.some(file => file.id === operation.attachmentId && file.isImage)) {
      update(cardId, { errorKind: 'cover', error: 'Chỉ có thể đặt ảnh đã đính kèm làm ảnh bìa.' })
      return false
    }
    // A cached row can be deleted during a background GET. Cancel that read
    // before the write so its older snapshot cannot restore the deleted row.
    controllers.get(cardId)?.abort()
    const controller = new AbortController()
    controllers.set(cardId, controller)
    const revision = attachmentSessionRevision()
    const current = () => controllers.get(cardId) === controller && !controller.signal.aborted && revision === attachmentSessionRevision()
    const stopBoard = useBoardStore.subscribe((state, before) => {
      if (!current()) return
      if (!canReadAttachments(boardId, cardId)) get().deny(cardId)
      else if (operation && (!canEditAttachments(boardId, cardId) || state.currentBoardId !== before.currentBoardId)) get().cancel(cardId)
    })
    update(cardId, { loading: !operation, pending: !!operation, progress: null, error: '', errorKind: operation?.kind })
    let written = false
    let coverWritePending = false
    const refreshCovers = previous.needsRefresh || operation?.kind === 'cover' || operation?.kind === 'color'
      || (operation?.kind === 'upload' && operation.asCover)
      || (operation?.kind === 'delete' && previous.data?.coverAttachment?.id === operation.attachmentId)
    try {
      const api = attachmentApi()
      if (operation) {
        let result = previous.data!
        if (operation.kind === 'upload') {
          const file = await api.upload(cardId, operation.file, controller.signal,
            value => { if (current()) update(cardId, { progress: value }) })
          if (!current()) return false
          result = { ...result, attachments: [...result.attachments.filter(item => item.id !== file.id), file] }
          written = true
          update(cardId, { data: result, needsRefresh: true, progress: null })
          onWritten?.()
          if (operation.asCover && current() && canEditAttachments(boardId, cardId)) {
            coverWritePending = true
            const coverAttachment = await api.setCover(cardId, file.id, controller.signal)
            if (!current()) return false
            coverWritePending = false
            result = { ...result, coverAttachment, coverColor: null,
              attachments: result.attachments.map(item => ({ ...item, isCover: item.id === coverAttachment?.id })) }
          }
        } else if (operation.kind === 'delete') {
          await api.delete(cardId, operation.attachmentId, controller.signal)
          if (!current()) return false
          invalidateAttachmentUrls(cardId, operation.attachmentId)
          result = { ...result, attachments: result.attachments.filter(item => item.id !== operation.attachmentId),
            coverAttachment: result.coverAttachment?.id === operation.attachmentId ? null : result.coverAttachment }
        } else if (operation.kind === 'color') {
          const coverColor = await api.setCoverColor(cardId, operation.color, controller.signal)
          if (!current()) return false
          result = { ...result, coverAttachment: null, coverColor, attachments: result.attachments.map(file => ({ ...file, isCover: false })) }
        } else {
          const coverAttachment = await api.setCover(cardId, operation.attachmentId, controller.signal)
          if (!current()) return false
          result = { ...result, coverAttachment, coverColor: null,
            attachments: result.attachments.map(file => ({ ...file, isCover: file.id === coverAttachment?.id })) }
        }
        written = true
        applyCover(boardId, result)
        update(cardId, { data: result, needsRefresh: true, progress: null })
        // BE records only attachment add/remove events. Notify after confirmed write,
        // even if the following GET fails; never manufacture an activity locally.
        if (operation.kind === 'delete') onWritten?.()
      }
      const [response] = await Promise.all([api.list(cardId, controller.signal),
        refreshCovers ? refreshBoardCovers(boardId, controller.signal) : Promise.resolve()])
      if (!current()) return written
      const result = attachmentSnapshotSchema.parse(response)
      if (result.cardId !== cardId) throw new ApiError('Invalid card response', 502)
      for (const file of get().cards[cardId]?.data?.attachments ?? []) {
        if (!result.attachments.some(item => item.id === file.id)) invalidateAttachmentUrls(cardId, file.id)
      }
      applyCover(boardId, result)
      update(cardId, { data: result, loading: false, pending: false, forbidden: false, needsRefresh: false })
      return true
    } catch (error) {
      if (!current()) return false
      const forbidden = error instanceof ApiError && error.status === 403
      const missing = error instanceof ApiError && error.status === 404
      const missingCard = missing && error.code === 'CARD_NOT_FOUND'
      const missingAttachment = missing && error.code === 'ATTACHMENT_NOT_FOUND'
      const uncertain = !!operation && !written && (!(error instanceof ApiError)
        || (error.status >= 500 && error.code !== 'COVER_COLOR_UNAVAILABLE'))
      if (forbidden || (missing && !missingAttachment)) invalidateAttachmentUrls(cardId)
      if (missingAttachment) {
        const target = operation && 'attachmentId' in operation ? operation.attachmentId : undefined
        invalidateAttachmentUrls(cardId, target ?? undefined)
      }
      // A missing target file says nothing about another file's confirmed cover.
      // Discard the stale snapshot and reconcile with the existing guarded GET
      // path; never replay the failed mutation or infer a cover removal from it.
      if (missingAttachment && operation && !written) {
        update(cardId, { data: undefined, loading: false, pending: false, needsRefresh: true, error: message(error) })
        if (current()) await get().load(boardId, cardId)
        return false
      }
      if (missingCard) applyCover(boardId, { cardId, attachments: [], coverAttachment: null })
      update(cardId, { loading: false, pending: false, forbidden, needsRefresh: written || uncertain || previous.needsRefresh || (missing && !missingCard),
        ...(forbidden || missing ? { data: undefined } : {}),
        error: coverWritePending ? 'Đã đính kèm ảnh nhưng chưa xác nhận được ảnh bìa. Hãy làm mới danh sách rồi chọn lại ảnh nếu cần.'
          : written ? 'Thay đổi đã được lưu, nhưng chưa tải lại được dữ liệu. Thử lại chỉ làm mới danh sách.'
          : uncertain ? 'Chưa xác định máy chủ đã lưu thay đổi hay chưa. Hãy làm mới danh sách trước khi thao tác lại.'
            : message(error) })
      return written
    } finally {
      stopBoard()
      if (controllers.get(cardId) === controller) {
        controllers.delete(cardId)
        if (queuedRefreshes.delete(cardId)) void get().load(boardId, cardId)
      }
    }
  }
  return {
    cards: {},
    deny: cardId => {
      controllers.get(cardId)?.abort(); controllers.delete(cardId)
      queuedRefreshes.delete(cardId)
      invalidateAttachmentUrls(cardId)
      update(cardId, { data: undefined, pending: false, loading: false, forbidden: true, errorKind: undefined,
        error: 'Quyền truy cập đã thay đổi. Hãy tải lại bảng để kiểm tra quyền.' })
    },
    load: (boardId, cardId) => run(boardId, cardId),
    refreshAfterEvent: (boardId, cardId) => {
      if (controllers.has(cardId)) queuedRefreshes.add(cardId)
      else void run(boardId, cardId)
    },
    mutate: (boardId, cardId, operation, onWritten) => run(boardId, cardId, operation, onWritten),
    cancel: cardId => {
      controllers.get(cardId)?.abort(); controllers.delete(cardId)
      queuedRefreshes.delete(cardId)
      const pending = get().cards[cardId]?.pending
      update(cardId, { pending: false, loading: false, progress: null, ...(pending ? { needsRefresh: true } : {}) })
    },
  }
})
subscribeAttachmentSession(() => {
  controllers.forEach(controller => controller.abort()); controllers.clear()
  queuedRefreshes.clear()
  useAttachmentStore.setState({ cards: {} })
})
