import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../../../api'
import { apiSessionRevision } from '../../auth/apiSession'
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
import { useBoardViewCache } from '../boardViewCacheState'
import { useCardResource, useCardSession } from '../useCardResource'
import { ActivityEntry, ActivityStatus } from '../activity/ActivityEntry'
import type { ActivityLogDto } from '../activity/activityApi'

interface FeedActivity {
  data?: ActivityLogDto[]
  loading: boolean
  error?: unknown
  reload: () => void
}

function permissionMessage(error: unknown): string {
  return error instanceof ApiError && (error.status === 401 || error.status === 403)
    ? commentErrorMessage(error) : ''
}

export function CardComments({ board, card, activity }: { board: Board; card: BoardCardItem; activity?: FeedActivity }) {
  const currentUserId = useAuthStore(state => state.user?.id ?? null)
  const session = useCardSession()
  if (!currentUserId) return null
  return <CardCommentsContent key={`${board.id}:${card.id}:${currentUserId}:${session}`} board={board} cardId={card.id} session={session} activity={activity} />
}

function CardCommentsContent({ board, cardId, session, activity }: { board: Board; cardId: string; session: number; activity?: FeedActivity }) {
  const currentUser = useAuthStore(state => state.user)
  const currentUserId = currentUser?.id ?? null
  const [writeDenied, setWriteDenied] = useState('')
  const cache = useBoardViewCache()?.comments
  const read = useCallback((signal: AbortSignal) => commentApi.getCardComments(cardId, signal), [cardId])
  const { data, loading, error, reload, update: setComments } = useCardResource(cache, cardId, read)
  const denied = writeDenied || permissionMessage(error)
  const writable = !denied && Boolean(currentUserId) && canWriteComments(board)
  const writeScope = useMemo(() => ({ role: board.role, denied }), [board.role, denied])
  const activeWriteScope = useRef(writeScope)
  const comments = data ?? []
  const loadError = error ? commentErrorMessage(error) : ''
  const feed = [
    ...comments.map(comment => ({ kind: 'comment' as const, time: comment.createdAt, comment })),
    ...(activity?.data ?? []).map(item => ({ kind: 'activity' as const, time: item.createdAt, item })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))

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
  const sectionRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const resetWriting = useCallback(() => {
    setNewContentDraft(emptyMentionDraft())
    setComposerExpanded(false)
    setCreateError('')
    setEditDrafts({}); setEditErrors({}); setDeleteErrors({})
    setEditingCommentId(null); setConfirmDeleteId(null)
    creatingRef.current = false; setCreating(false)
    mutatingCommentRef.current = {}; setMutatingCommentIds({})
  }, [])

  useLayoutEffect(() => {
    if (activeWriteScope.current === writeScope) return
    activeWriteScope.current = writeScope
    resetWriting()
  }, [writeScope, resetWriting])

  const handlePermissionError = (error: unknown) => {
    const message = permissionMessage(error)
    if (!message) return
    activeWriteScope.current = { role: undefined, denied: message }
    setWriteDenied(message)
  }

  const isCurrentWrite = () => mountedRef.current && session === apiSessionRevision() && activeWriteScope.current === writeScope

  const targetCommentId = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('commentId')
  const hasTargetComment = !!targetCommentId && comments.some(comment => comment.id === targetCommentId)
  useEffect(() => {
    if (!hasTargetComment) return
    let highlighted: HTMLElement | undefined
    let clearHighlight: ReturnType<typeof setTimeout> | undefined
    const highlightClasses = ['ring-2', 'ring-indigo-500', 'bg-indigo-500/10']
    const scroll = setTimeout(() => {
      highlighted = Array.from(sectionRef.current?.querySelectorAll<HTMLElement>('[data-comment-id]') ?? [])
        .find(element => element.dataset.commentId === targetCommentId)
      highlighted?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      highlighted?.classList.add(...highlightClasses)
      clearHighlight = setTimeout(() => highlighted?.classList.remove(...highlightClasses), 3000)
    }, 150)
    return () => {
      clearTimeout(scroll)
      clearTimeout(clearHighlight)
      highlighted?.classList.remove(...highlightClasses)
    }
  }, [hasTargetComment, targetCommentId])

  const handleCreateComment = async () => {
    if (!isCurrentWrite() || !writable || loading || loadError || creatingRef.current) return
    const parsed = commentContentSchema.safeParse(newContentDraft.content)
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Nội dung bình luận không hợp lệ.')
      return
    }

    creatingRef.current = true
    setCreating(true)
    setCreateError('')

    try {
      const created = await commentApi.createComment(cardId, newContentDraft.content, newContentDraft.mentions)
      if (!isCurrentWrite()) return
      setComments(prev => [...prev, created])
      setNewContentDraft(emptyMentionDraft())
      setComposerExpanded(false)
    } catch (error) {
      if (!isCurrentWrite()) return
      setCreateError(commentErrorMessage(error))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite()) {
        creatingRef.current = false
        setCreating(false)
      }
    }
  }

  const handleStartEdit = (comment: CardCommentDto) => {
    if (!isCurrentWrite() || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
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
    if (!isCurrentWrite() || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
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

    mutatingCommentRef.current[comment.id] = true
    setMutatingCommentIds(prev => ({ ...prev, [comment.id]: 'edit' }))
    setEditErrors(prev => ({ ...prev, [comment.id]: '' }))

    try {
      const updated = await commentApi.updateComment(comment.id, rawDraft.content, rawDraft.mentions)
      if (!isCurrentWrite()) return
      setComments(prev => prev.map(item => (item.id === comment.id ? updated : item)))
      setEditingCommentId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentWrite()) return
      setEditErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite()) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  const handleRequestDelete = (comment: CardCommentDto) => {
    if (!isCurrentWrite() || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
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
    if (!isCurrentWrite() || !writable || !canManageOwnComment(board, comment, currentUserId) || mutatingCommentRef.current[comment.id]) {
      return
    }
    mutatingCommentRef.current[comment.id] = true
    setMutatingCommentIds(prev => ({ ...prev, [comment.id]: 'delete' }))
    setDeleteErrors(prev => ({ ...prev, [comment.id]: '' }))

    try {
      await commentApi.deleteComment(comment.id)
      if (!isCurrentWrite()) return
      setComments(prev => prev.filter(item => item.id !== comment.id))
      setConfirmDeleteId(prev => (prev === comment.id ? null : prev))
    } catch (error) {
      if (!isCurrentWrite()) return
      setDeleteErrors(prev => ({
        ...prev,
        [comment.id]: commentErrorMessage(error),
      }))
      handlePermissionError(error)
    } finally {
      if (isCurrentWrite()) {
        mutatingCommentRef.current[comment.id] = false
        setMutatingCommentIds(prev => ({ ...prev, [comment.id]: undefined }))
      }
    }
  }

  return (
    <section
      ref={sectionRef}
      aria-label="Bình luận của thẻ"
      className="card-comments-panel"
      style={{ borderColor: 'var(--clr-border-subtle)' }}
    >
      {denied && !loadError && <p role="alert" className="text-sm text-rose-400">{denied}</p>}
      {writable && (
        <form
          noValidate
          className="card-comment-composer flex items-start gap-2"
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
                <button type="submit" className="board-tool-button board-tool-button--primary" disabled={creating || loading || Boolean(loadError) || !newContentDraft.content.trim()}>
                  {creating ? 'Đang lưu...' : 'Lưu'}
                </button>
                <button type="button" className="board-tool-button" disabled={creating} onClick={() => {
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

      <div className="card-activity-timeline" tabIndex={0} aria-label={activity ? 'Nhật ký hoạt động' : 'Dòng thời gian của thẻ'} role="region">
      {activity && <ActivityStatus {...activity} />}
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
          <button type="button" className="label-button" onClick={reload}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !loadError && feed.length === 0 && !activity?.loading && (
        <p className="text-sm text-[var(--clr-text-muted)]">{activity && !activity.error ? 'Chưa có hoạt động.' : 'Chưa có bình luận.'}</p>
      )}

      {feed.length > 0 && (
        <ul aria-label={activity ? 'Dòng thời gian bình luận và hoạt động' : 'Danh sách bình luận'} className="space-y-4">
          {feed.map(entry => {
            if (entry.kind === 'activity') return <ActivityEntry key={`activity:${entry.item.id}`} activity={entry.item} />
            const { comment } = entry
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
                className="space-y-1.5 [overflow-wrap:anywhere]"
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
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
                  <p className="card-comment-bubble ml-9 whitespace-pre-wrap rounded-lg px-3 py-2 text-sm"><MentionText content={comment.content} mentions={comment.mentions} /></p>
                ) : (
                  <form
                    noValidate
                    className="ml-9 space-y-2"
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
                      <button type="submit" className="board-tool-button board-tool-button--primary" disabled={isMutating}>
                        {mutatingMode === 'edit' ? 'Đang lưu...' : 'Lưu'}
                      </button>
                      <button
                        type="button"
                        className="board-tool-button"
                        disabled={isMutating}
                        onClick={() => handleCancelEdit(comment.id)}
                      >
                        Hủy
                      </button>
                    </div>
                  </form>
                )}

                {canManage && !isEditing && !isConfirmingDelete && (
                  <div className="ml-9 flex flex-wrap gap-2 pt-1">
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
    </div>
    </section>
  )
}
