import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Board, BoardCardItem } from '../types/board.types'
import {
  canManageOwnComment,
  canWriteComments,
  commentContentSchema,
  commentErrorMessage,
  formatCommentTime,
  getInitials,
  type CardCommentDto,
} from './comment'
import { commentApi } from './commentApi'

export function CardComments({ board, card }: { board: Board; card: BoardCardItem }) {
  const currentUserId = useAuthStore(state => state.user?.id ?? null)
  if (!currentUserId) return null
  return <CardCommentsContent key={`${card.id}:${currentUserId}`} board={board} cardId={card.id} />
}

function CardCommentsContent({ board, cardId }: { board: Board; cardId: string }) {
  const currentUserId = useAuthStore(state => state.user?.id ?? null)
  const writable = Boolean(currentUserId) && canWriteComments(board)

  const [comments, setComments] = useState<CardCommentDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [newContentDraft, setNewContentDraft] = useState('')
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editDrafts, setEditDrafts] = useState<Record<string, string>>({})
  const [editErrors, setEditErrors] = useState<Record<string, string>>({})

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleteErrors, setDeleteErrors] = useState<Record<string, string>>({})

  const [mutatingCommentIds, setMutatingCommentIds] = useState<Record<string, 'edit' | 'delete' | undefined>>({})
  const mutatingCommentRef = useRef<Record<string, boolean>>({})

  const mountedRef = useRef(true)
  const activeCardIdRef = useRef(cardId)
  const loadRequestIdRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    activeCardIdRef.current = cardId
    const requestId = ++loadRequestIdRef.current

    commentApi
      .getCardComments(cardId)
      .then(items => {
        if (!mountedRef.current || activeCardIdRef.current !== cardId || loadRequestIdRef.current !== requestId) {
          return
        }
        setComments(items)
        setLoadError('')
        setLoading(false)
      })
      .catch(error => {
        if (!mountedRef.current || activeCardIdRef.current !== cardId || loadRequestIdRef.current !== requestId) {
          return
        }
        setLoadError(commentErrorMessage(error))
        setLoading(false)
      })

    return () => {
      mountedRef.current = false
    }
  }, [cardId])

  const isCurrentCard = useCallback(
    (targetCardId: string) => mountedRef.current && activeCardIdRef.current === targetCardId,
    [],
  )

  const handleRetryLoad = () => {
    const requestCardId = cardId
    const requestId = ++loadRequestIdRef.current
    setLoading(true)
    setLoadError('')

    commentApi
      .getCardComments(requestCardId)
      .then(items => {
        if (!isCurrentCard(requestCardId) || loadRequestIdRef.current !== requestId) return
        setComments(items)
        setLoadError('')
        setLoading(false)
      })
      .catch(error => {
        if (!isCurrentCard(requestCardId) || loadRequestIdRef.current !== requestId) return
        setLoadError(commentErrorMessage(error))
        setLoading(false)
      })
  }

  const handleCreateComment = async () => {
    if (!writable || loading || loadError || creatingRef.current) return
    const parsed = commentContentSchema.safeParse(newContentDraft)
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Nội dung bình luận không hợp lệ.')
      return
    }

    const requestCardId = cardId
    creatingRef.current = true
    setCreating(true)
    setCreateError('')

    try {
      const created = await commentApi.createComment(requestCardId, parsed.data)
      if (!isCurrentCard(requestCardId)) return
      setComments(prev => [...prev, created])
      setNewContentDraft('')
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setCreateError(commentErrorMessage(error))
    } finally {
      if (isCurrentCard(requestCardId)) {
        creatingRef.current = false
        setCreating(false)
      }
    }
  }

  const handleStartEdit = (comment: CardCommentDto) => {
    if (!canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    setConfirmDeleteId(prev => (prev === comment.id ? null : prev))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))
    setEditErrors(prev => ({ ...prev, [comment.id]: '' }))
    setEditDrafts(prev => ({ ...prev, [comment.id]: comment.content }))
    setEditingCommentId(comment.id)
  }

  const handleCancelEdit = (commentId: string) => {
    if (mutatingCommentRef.current[commentId]) return
    setEditingCommentId(prev => (prev === commentId ? null : prev))
    setEditErrors(prev => ({ ...prev, [commentId]: '' }))
  }

  const handleSaveEdit = async (comment: CardCommentDto) => {
    if (!canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    const rawDraft = editDrafts[comment.id] ?? ''
    const parsed = commentContentSchema.safeParse(rawDraft)
    if (!parsed.success) {
      setEditErrors(prev => ({
        ...prev,
        [comment.id]: parsed.error.issues[0]?.message ?? 'Nội dung bình luận không hợp lệ.',
      }))
      return
    }

    const requestCardId = cardId
    mutatingCommentRef.current[comment.id] = true
    setMutatingCommentIds(prev => ({ ...prev, [comment.id]: 'edit' }))
    setEditErrors(prev => ({ ...prev, [comment.id]: '' }))

    try {
      const updated = await commentApi.updateComment(comment.id, parsed.data)
      if (!isCurrentCard(requestCardId)) return
      setComments(prev => prev.map(item => (item.id === comment.id ? updated : item)))
      setEditingCommentId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setEditErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
    } finally {
      if (isCurrentCard(requestCardId)) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  const handleRequestDelete = (comment: CardCommentDto) => {
    if (!canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    setEditingCommentId(prev => (prev === comment.id ? null : prev))
    setEditErrors(prev => ({ ...prev, [comment.id]: '' }))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))
    setConfirmDeleteId(comment.id)
  }

  const handleCancelDelete = (commentId: string) => {
    if (mutatingCommentRef.current[commentId]) return
    setConfirmDeleteId(prev => (prev === commentId ? null : prev))
    setDeleteErrors(prev => ({ ...prev, [commentId]: '' }))
  }

  const handleConfirmDelete = async (comment: CardCommentDto) => {
    if (!canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    const requestCardId = cardId
    mutatingCommentRef.current[comment.id] = true
    setMutatingCommentIds(prev => ({ ...prev, [comment.id]: 'delete' }))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))

    try {
      await commentApi.deleteComment(comment.id)
      if (!isCurrentCard(requestCardId)) return
      setComments(prev => prev.filter(item => item.id !== comment.id))
      setConfirmDeleteId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setDeleteErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
    } finally {
      if (isCurrentCard(requestCardId)) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  return (
    <section
      aria-label="Bình luận của thẻ"
      className="mt-6 space-y-4 border-t pt-4"
      style={{ borderColor: 'var(--clr-border-subtle)' }}
    >
      <h3 className="font-semibold">Bình luận</h3>

      {writable && (
        <form
          noValidate
          className="space-y-2"
          aria-busy={creating}
          onSubmit={event => {
            event.preventDefault()
            void handleCreateComment()
          }}
        >
          <label className="block text-sm">
            Viết bình luận
            <textarea
              rows={2}
              className="label-input"
              placeholder="Nhập bình luận của bạn..."
              disabled={creating || loading || Boolean(loadError)}
              value={newContentDraft}
              onChange={event => setNewContentDraft(event.target.value)}
            />
          </label>
          {createError && (
            <p role="alert" className="text-sm text-rose-400">
              {createError}
            </p>
          )}
          <div>
            <button type="submit" className="label-button" disabled={creating || loading || Boolean(loadError)}>
              {creating ? 'Đang gửi...' : 'Gửi'}
            </button>
          </div>
        </form>
      )}

      {loading && (
        <p role="status" className="text-sm">
          Đang tải bình luận...
        </p>
      )}

      {!loading && loadError && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-rose-400">
            {loadError}
          </p>
          <button type="button" className="label-button" onClick={handleRetryLoad}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !loadError && comments.length === 0 && (
        <p className="text-sm">Thẻ chưa có bình luận.</p>
      )}

      {!loading && !loadError && comments.length > 0 && (
        <ul aria-label="Danh sách bình luận" className="space-y-3">
          {[...comments].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(comment => {
            const canManage = canManageOwnComment(board, comment, currentUserId)
            const isEditing = canManage && editingCommentId === comment.id
            const isConfirmingDelete = canManage && confirmDeleteId === comment.id
            const mutatingMode = mutatingCommentIds[comment.id]
            const isMutating = Boolean(mutatingMode)
            const editDraft = editDrafts[comment.id] ?? comment.content
            const editError = editErrors[comment.id] ?? ''
            const deleteError = deleteErrors[comment.id] ?? ''
            const initials =
              comment.author.initials || getInitials(comment.author.fullName || comment.author.email)

            return (
              <li
                key={comment.id}
                data-comment-id={comment.id}
                aria-busy={isMutating}
                className="space-y-2 rounded-lg border p-3"
                style={{ borderColor: 'var(--clr-border-subtle)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {comment.author.avatarUrl ? (
                      <img
                        src={comment.author.avatarUrl}
                        alt={`Avatar ${comment.author.fullName}`}
                        data-comment-avatar={comment.id}
                        className="h-7 w-7 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        data-comment-avatar={comment.id}
                        aria-label={`Avatar ${comment.author.fullName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-indigo-500/20 text-xs font-semibold text-indigo-300"
                      >
                        {initials}
                      </span>
                    )}
                    <span className="text-sm font-medium">{comment.author.fullName}</span>
                  </div>
                  <time
                    dateTime={comment.createdAt}
                    className="text-xs opacity-75"
                  >
                    {formatCommentTime(comment.createdAt)}
                  </time>
                </div>

                {!isEditing ? (
                  <p className="whitespace-pre-wrap text-sm">{comment.content}</p>
                ) : (
                  <form
                    noValidate
                    className="space-y-2"
                    onSubmit={event => {
                      event.preventDefault()
                      void handleSaveEdit(comment)
                    }}
                  >
                    <label className="block text-sm">
                      Nội dung chỉnh sửa bình luận
                      <textarea
                        rows={2}
                        className="label-input"
                        autoFocus
                        disabled={isMutating}
                        value={editDraft}
                        onChange={event =>
                          setEditDrafts(prev => ({ ...prev, [comment.id]: event.target.value }))
                        }
                      />
                    </label>
                    {editError && (
                      <p role="alert" className="text-sm text-rose-400">
                        {editError}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className="label-button" disabled={isMutating}>
                        {mutatingMode === 'edit' ? 'Đang lưu...' : 'Lưu'}
                      </button>
                      <button
                        type="button"
                        className="label-button"
                        disabled={isMutating}
                        onClick={() => handleCancelEdit(comment.id)}
                      >
                        Hủy
                      </button>
                    </div>
                  </form>
                )}

                {canManage && !isEditing && !isConfirmingDelete && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      className="label-button text-xs"
                      disabled={isMutating}
                      onClick={() => handleStartEdit(comment)}
                    >
                      Chỉnh sửa
                    </button>
                    <button
                      type="button"
                      className="label-button text-xs"
                      disabled={isMutating}
                      onClick={() => handleRequestDelete(comment)}
                    >
                      Xóa
                    </button>
                  </div>
                )}

                {isConfirmingDelete && (
                  <div className="space-y-2 pt-1">
                    {deleteError && (
                      <p role="alert" className="text-sm text-rose-400">
                        {deleteError}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="label-button text-xs"
                        disabled={isMutating}
                        onClick={() => void handleConfirmDelete(comment)}
                      >
                        {mutatingMode === 'delete' ? 'Đang xóa...' : 'Xác nhận xóa'}
                      </button>
                      <button
                        type="button"
                        className="label-button text-xs"
                        disabled={isMutating}
                        onClick={() => handleCancelDelete(comment.id)}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
