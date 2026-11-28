import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError } from '../../../api'
import { apiSessionRevision, subscribeApiSession } from '../../auth/apiSession'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type { Board, BoardCardItem } from '../types/board.types'
import {
  canManageOwnComment,
  canWriteComments,
  commentContentSchema,
  commentErrorMessage,
  formatCommentTime,
  formatRelativeCommentTime,
  getInitials,
  type CardCommentDto,
} from './comment'
import { commentApi } from './commentApi'
import { MentionInput } from './MentionInput'
import { MentionText } from './MentionText'
import { emptyMentionDraft, type MentionDraft } from './mention'
import { UserAvatar } from '../components/UserAvatar'

export function CardComments({ board, card }: { board: Board; card: BoardCardItem }) {
  const currentUserId = useAuthStore(state => state.user?.id ?? null)
  const session = useSyncExternalStore(subscribeApiSession, apiSessionRevision, apiSessionRevision)
  if (!currentUserId) return null
  return <CardCommentsContent key={`${board.id}:${card.id}:${currentUserId}:${session}`} board={board} cardId={card.id} />
}

function CardCommentsContent({ board, cardId }: { board: Board; cardId: string }) {
  const currentUser = useAuthStore(state => state.user)
  const currentUserId = currentUser?.id ?? null
  const [denied, setDenied] = useState('')
  const writable = !denied && Boolean(currentUserId) && canWriteComments(board)
  const writeScope = useMemo(() => ({ role: board.role, denied }), [board.role, denied])
  const activeWriteScope = useRef(writeScope)
  useLayoutEffect(() => { activeWriteScope.current = writeScope }, [writeScope])

  const [comments, setComments] = useState<CardCommentDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [newContentDraft, setNewContentDraft] = useState<MentionDraft>(emptyMentionDraft)
  const [composerExpanded, setComposerExpanded] = useState(false)
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editDrafts, setEditDrafts] = useState<Record<string, MentionDraft>>({})
  const [editErrors, setEditErrors] = useState<Record<string, string>>({})

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleteErrors, setDeleteErrors] = useState<Record<string, string>>({})

  const [mutatingCommentIds, setMutatingCommentIds] = useState<Record<string, 'edit' | 'delete' | undefined>>({})
  const mutatingCommentRef = useRef<Record<string, boolean>>({})

  const mountedRef = useRef(true)
  const activeCardIdRef = useRef(cardId)
  const loadRequestIdRef = useRef(0)
  const sectionRef = useRef<HTMLElement>(null)
  const previousRole = useRef(board.role)

  useEffect(() => {
    if (previousRole.current === board.role) return
    previousRole.current = board.role
    setNewContentDraft(emptyMentionDraft())
    setComposerExpanded(false)
    setEditDrafts({}); setEditErrors({}); setDeleteErrors({})
    setEditingCommentId(null); setConfirmDeleteId(null)
    creatingRef.current = false; setCreating(false)
    mutatingCommentRef.current = {}; setMutatingCommentIds({})
  }, [board.role])

  const handlePermissionError = (error: unknown) => {
    if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 403)) return
    activeWriteScope.current = { role: undefined, denied: commentErrorMessage(error) }
    setDenied(commentErrorMessage(error))
    setNewContentDraft(emptyMentionDraft())
    setEditDrafts({})
    setEditingCommentId(null)
    setConfirmDeleteId(null)
  }

  const highlightTarget = () => {
    const targetCommentId = new URLSearchParams(window.location.search).get('commentId')
    if (!targetCommentId) return
    // Compare dataset values directly: URL text must never become selector syntax.
    const el = Array.from(sectionRef.current?.querySelectorAll<HTMLElement>('[data-comment-id]') ?? [])
      .find(item => item.dataset.commentId === targetCommentId)
    if (!el) return
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    el.classList.add('ring-2', 'ring-indigo-500', 'bg-indigo-500/10')
    return window.setTimeout(() => el.classList.remove('ring-2', 'ring-indigo-500', 'bg-indigo-500/10'), 3000)
  }

  useEffect(() => {
    if (loading || loadError) return
    const timer = highlightTarget()
    return () => window.clearTimeout(timer)
  }, [loading, loadError, comments])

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
        handlePermissionError(error)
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
  const isCurrentWrite = (targetCardId: string) => isCurrentCard(targetCardId) && activeWriteScope.current === writeScope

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
        handlePermissionError(error)
        setLoading(false)
      })
  }

  const handleCreateComment = async () => {
    if (!isCurrentWrite(cardId) || !writable || loading || loadError || creatingRef.current) return
    const parsed = commentContentSchema.safeParse(newContentDraft.content)
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Nội dung bình luận không hợp lệ.')
      return
    }

    const requestCardId = cardId
    creatingRef.current = true
    setCreating(true)
    setCreateError('')

    try {
      const created = await commentApi.createComment(requestCardId, newContentDraft.content, newContentDraft.mentions)
      if (!isCurrentWrite(requestCardId)) return
      setComments(prev => [...prev, created])
      setNewContentDraft(emptyMentionDraft())
      setComposerExpanded(false)
    } catch (error) {
      if (!isCurrentWrite(requestCardId)) return
      setCreateError(commentErrorMessage(error))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite(requestCardId)) {
        creatingRef.current = false
        setCreating(false)
      }
    }
  }

  const handleStartEdit = (comment: CardCommentDto) => {
    if (!isCurrentWrite(cardId) || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    setConfirmDeleteId(prev => (prev === comment.id ? null : prev))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))
    setEditErrors(prev => ({ ...prev, [comment.id]: '' }))
    setEditDrafts(prev => ({ ...prev, [comment.id]: { content: comment.content, mentions: comment.mentions ?? [] } }))
    setEditingCommentId(comment.id)
  }

  const handleCancelEdit = (commentId: string) => {
    if (mutatingCommentRef.current[commentId]) return
    setEditingCommentId(prev => (prev === commentId ? null : prev))
    setEditErrors(prev => ({ ...prev, [commentId]: '' }))
  }

  const handleSaveEdit = async (comment: CardCommentDto) => {
    if (!isCurrentWrite(cardId) || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    const rawDraft = editDrafts[comment.id] ?? emptyMentionDraft()
    const parsed = commentContentSchema.safeParse(rawDraft.content)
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
      const updated = await commentApi.updateComment(comment.id, rawDraft.content, rawDraft.mentions)
      if (!isCurrentWrite(requestCardId)) return
      setComments(prev => prev.map(item => (item.id === comment.id ? updated : item)))
      setEditingCommentId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentWrite(requestCardId)) return
      setEditErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite(requestCardId)) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  const handleRequestDelete = (comment: CardCommentDto) => {
    if (!isCurrentWrite(cardId) || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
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
    if (!isCurrentWrite(cardId) || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    const requestCardId = cardId
    mutatingCommentRef.current[comment.id] = true
    setMutatingCommentIds(prev => ({ ...prev, [comment.id]: 'delete' }))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))

    try {
      await commentApi.deleteComment(comment.id)
      if (!isCurrentWrite(requestCardId)) return
      setComments(prev => prev.filter(item => item.id !== comment.id))
      setConfirmDeleteId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentWrite(requestCardId)) return
      setDeleteErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite(requestCardId)) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  return (
    <section
      ref={sectionRef}
      aria-label="Bình luận của thẻ"
      className="mt-6 space-y-4 border-t pt-4"
      style={{ borderColor: 'var(--clr-border-subtle)' }}
    >
      {denied && !loadError && <p role="alert" className="text-sm text-rose-400">{denied}</p>}
      {writable && (
        <form
          noValidate
          className="flex items-start gap-2"
          aria-busy={creating}
          onSubmit={event => {
            event.preventDefault()
            void handleCreateComment()
          }}
        >
          <UserAvatar
            name={currentUser?.name || currentUser?.email || ''}
            avatarUrl={currentUser?.avatarUrl}
            sizeClassName="h-8 w-8"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <MentionInput
              cardId={cardId}
              rows={composerExpanded ? 3 : 1}
              placeholder="Viết bình luận..."
              disabled={creating || loading || Boolean(loadError)}
              draft={newContentDraft}
              label="Viết bình luận"
              onFocus={() => setComposerExpanded(true)}
              onChange={draft => {
                setComposerExpanded(true)
                setNewContentDraft(draft)
              }}
            />
            {createError && (
              <p role="alert" className="text-sm text-rose-400">
                {createError}
              </p>
            )}
            {composerExpanded && (
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="label-button" disabled={creating || loading || Boolean(loadError) || !newContentDraft.content.trim()}>
                  {creating ? 'Đang lưu...' : 'Lưu'}
                </button>
                <button type="button" className="label-button" disabled={creating} onClick={() => {
                  setNewContentDraft(emptyMentionDraft())
                  setCreateError('')
                  setComposerExpanded(false)
                }}>
                  Hủy
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {loading && (
        <div role="status" aria-label="Đang tải bình luận" className="space-y-2">
          <div className="h-4 w-1/3 animate-pulse rounded bg-[var(--clr-surface-badge)]" />
          <div className="h-12 animate-pulse rounded-lg bg-[var(--clr-surface-badge)]" />
        </div>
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
        <p className="text-sm text-[var(--clr-text-muted)]">Chưa có bình luận.</p>
      )}

      {!loading && !loadError && comments.length > 0 && (
        <ul aria-label="Danh sách bình luận" className="space-y-3">
          {[...comments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(comment => {
            const canManage = writable && canManageOwnComment(board, comment, currentUserId)
            const isEditing = canManage && editingCommentId === comment.id
            const isConfirmingDelete = canManage && confirmDeleteId === comment.id
            const mutatingMode = mutatingCommentIds[comment.id]
            const isMutating = Boolean(mutatingMode)
            const editDraft = editDrafts[comment.id] ?? { content: comment.content, mentions: comment.mentions ?? [] }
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
                    <UserAvatar
                      name={comment.author.fullName}
                      avatarUrl={comment.author.avatarUrl}
                      data-comment-avatar={comment.id}
                      initials={initials}
                      sizeClassName="h-7 w-7"
                    />
                    <span className="text-sm font-medium">{comment.author.fullName}</span>
                  </div>
                  <time
                    dateTime={comment.createdAt}
                    title={formatCommentTime(comment.createdAt)}
                    className="text-xs opacity-75"
                  >
                    {formatRelativeCommentTime(comment.createdAt)}
                  </time>
                </div>

                {!isEditing ? (
                  <p className="whitespace-pre-wrap text-sm"><MentionText content={comment.content} mentions={comment.mentions} /></p>
                ) : (
                  <form
                    noValidate
                    className="space-y-2"
                    onSubmit={event => {
                      event.preventDefault()
                      void handleSaveEdit(comment)
                    }}
                  >
                    <div className="block text-sm">
                      <span>Nội dung chỉnh sửa bình luận</span>
                      <MentionInput
                        cardId={cardId}
                        rows={2}
                        autoFocus
                        label="Nội dung chỉnh sửa bình luận"
                        disabled={isMutating}
                        draft={editDraft}
                        onChange={draft => setEditDrafts(prev => ({ ...prev, [comment.id]: draft }))}
                      />
                    </div>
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
