import { useCallback, useEffect, useRef, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import type { Board, BoardCardItem } from '../types/board.types'
import {
  canEditChecklists,
  checklistErrorMessage,
  checklistItemContentSchema,
  checklistTitleSchema,
  type ChecklistDto,
} from './checklist'
import { checklistApi } from './checklistApi'

export function CardChecklists({ board, card, createFormOpen, onCreateFormClose }: {
  board: Board
  card: BoardCardItem
  createFormOpen: boolean
  onCreateFormClose: () => void
}) {
  return <CardChecklistsContent key={card.id} board={board} cardId={card.id}
    createFormOpen={createFormOpen} onCreateFormClose={onCreateFormClose} />
}

function CardChecklistsContent({ board, cardId, createFormOpen, onCreateFormClose }: {
  board: Board
  cardId: string
  createFormOpen: boolean
  onCreateFormClose: () => void
}) {
  const editable = canEditChecklists(board)

  const [checklists, setChecklists] = useState<ChecklistDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [titleDraft, setTitleDraft] = useState('')
  const [createError, setCreateError] = useState('')
  const [creatingChecklist, setCreatingChecklist] = useState(false)
  const creatingRef = useRef(false)

  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({})
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({})
  const [addingItemIds, setAddingItemIds] = useState<Record<string, boolean>>({})

  const [togglingItemIds, setTogglingItemIds] = useState<Record<string, boolean>>({})
  const [togglingChecklistIds, setTogglingChecklistIds] = useState<Record<string, boolean>>({})
  const [toggleErrors, setToggleErrors] = useState<Record<string, string>>({})
  const mutatingChecklistRef = useRef<Record<string, boolean>>({})

  const mountedRef = useRef(true)
  const activeCardIdRef = useRef(cardId)
  const loadRequestIdRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    activeCardIdRef.current = cardId
    return () => {
      mountedRef.current = false
    }
  }, [cardId])

  const isCurrentCard = useCallback(
    (targetCardId: string) => mountedRef.current && activeCardIdRef.current === targetCardId,
    [],
  )

  const loadChecklists = useCallback(async () => {
    const requestCardId = cardId
    const requestId = ++loadRequestIdRef.current
    try {
      const result = await checklistApi.getCardChecklists(requestCardId)
      if (!isCurrentCard(requestCardId) || loadRequestIdRef.current !== requestId) return
      setChecklists(result.checklists ?? [])
      setLoadError('')
      setLoading(false)
    } catch (error) {
      if (!isCurrentCard(requestCardId) || loadRequestIdRef.current !== requestId) return
      setLoadError(checklistErrorMessage(error))
      setLoading(false)
    }
  }, [cardId, isCurrentCard])

  const handleRetryLoad = () => {
    setLoading(true)
    setLoadError('')
    void loadChecklists()
  }

  useEffect(() => {
    void loadChecklists()
  }, [loadChecklists])

  const handleCreateChecklist = async () => {
    if (!editable || creatingRef.current) return
    const parsed = checklistTitleSchema.safeParse(titleDraft)
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Tiêu đề không hợp lệ.')
      return
    }

    const requestCardId = cardId
    creatingRef.current = true
    setCreatingChecklist(true)
    setCreateError('')

    try {
      const created = await checklistApi.createChecklist(requestCardId, parsed.data)
      if (!isCurrentCard(requestCardId)) return
      setChecklists(prev => [...prev, created])
      setTitleDraft('')
      onCreateFormClose()
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setCreateError(checklistErrorMessage(error))
    } finally {
      if (isCurrentCard(requestCardId)) {
        creatingRef.current = false
        setCreatingChecklist(false)
      }
    }
  }

  const handleAddItem = async (checklistId: string) => {
    if (!editable || mutatingChecklistRef.current[checklistId]) return
    const rawDraft = itemDrafts[checklistId] ?? ''
    const parsed = checklistItemContentSchema.safeParse(rawDraft)
    if (!parsed.success) {
      setItemErrors(prev => ({
        ...prev,
        [checklistId]: parsed.error.issues[0]?.message ?? 'Nội dung mục không hợp lệ.',
      }))
      return
    }

    const requestCardId = cardId
    mutatingChecklistRef.current[checklistId] = true
    setAddingItemIds(prev => ({ ...prev, [checklistId]: true }))
    setItemErrors(prev => ({ ...prev, [checklistId]: '' }))

    try {
      const result = await checklistApi.createChecklistItem(checklistId, parsed.data)
      if (!isCurrentCard(requestCardId)) return
      setChecklists(prev =>
        prev.map(ck =>
          ck.id === checklistId
            ? {
                ...ck,
                items: [...ck.items, result.item],
                totalItems: result.checklistSummary.totalItems,
                completedItems: result.checklistSummary.completedItems,
                progressPercentage: result.checklistSummary.progressPercentage,
              }
            : ck,
        ),
      )
      setItemDrafts(prev => ({ ...prev, [checklistId]: '' }))
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setItemErrors(prev => ({
        ...prev,
        [checklistId]: checklistErrorMessage(error),
      }))
    } finally {
      if (isCurrentCard(requestCardId)) {
        mutatingChecklistRef.current[checklistId] = false
        setAddingItemIds(prev => ({ ...prev, [checklistId]: false }))
      }
    }
  }

  const handleToggleItem = async (checklistId: string, itemId: string, nextCompleted: boolean) => {
    if (!editable || mutatingChecklistRef.current[checklistId]) return
    const requestCardId = cardId
    mutatingChecklistRef.current[checklistId] = true
    setTogglingChecklistIds(prev => ({ ...prev, [checklistId]: true }))
    setTogglingItemIds(prev => ({ ...prev, [itemId]: true }))
    setToggleErrors(prev => ({ ...prev, [checklistId]: '' }))

    try {
      const result = await checklistApi.toggleChecklistItem(itemId, nextCompleted)
      if (!isCurrentCard(requestCardId)) return
      setChecklists(prev =>
        prev.map(ck =>
          ck.id === checklistId
            ? {
                ...ck,
                items: ck.items.map(item => (item.id === itemId ? result.item : item)),
                totalItems: result.checklistSummary.totalItems,
                completedItems: result.checklistSummary.completedItems,
                progressPercentage: result.checklistSummary.progressPercentage,
              }
            : ck,
        ),
      )
    } catch (error) {
      if (!isCurrentCard(requestCardId)) return
      setToggleErrors(prev => ({
        ...prev,
        [checklistId]: checklistErrorMessage(error),
      }))
    } finally {
      if (isCurrentCard(requestCardId)) {
        mutatingChecklistRef.current[checklistId] = false
        setTogglingChecklistIds(prev => ({ ...prev, [checklistId]: false }))
        setTogglingItemIds(prev => ({ ...prev, [itemId]: false }))
      }
    }
  }

  if (!loading && !loadError && checklists.length === 0 && !createFormOpen) return null

  return (
    <section
      aria-label="Danh sách kiểm tra của thẻ"
      className="mt-6 space-y-4 border-t pt-4"
      style={{ borderColor: 'var(--clr-border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Danh sách kiểm tra</h3>
      </div>

      {editable && createFormOpen && (
        <form
          noValidate
          className="space-y-2 rounded-lg border p-3"
          style={{ borderColor: 'var(--clr-border-subtle)' }}
          aria-busy={creatingChecklist}
          onSubmit={event => {
            event.preventDefault()
            void handleCreateChecklist()
          }}
        >
          <label className="block text-sm">
            Tiêu đề Checklist
            <input
              type="text"
              className="label-input"
              autoFocus
              placeholder="Nhập tiêu đề Checklist..."
              disabled={creatingChecklist}
              value={titleDraft}
              onChange={event => setTitleDraft(event.target.value)}
            />
          </label>
          {createError && (
            <p role="alert" className="text-sm text-rose-400">
              {createError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="label-button" disabled={creatingChecklist}>
              {creatingChecklist ? 'Đang thêm...' : 'Thêm'}
            </button>
            <button
              type="button"
              className="label-button"
              disabled={creatingChecklist}
              onClick={() => {
                onCreateFormClose()
                setCreateError('')
                setTitleDraft('')
              }}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {loading && (
        <div role="status" aria-label="Đang tải danh sách kiểm tra" className="space-y-3">
          <div className="h-2 w-2/3 animate-pulse rounded bg-[var(--clr-surface-badge)]" />
          <div className="h-20 animate-pulse rounded-lg bg-[var(--clr-surface-badge)]" />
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

      {!loading &&
        !loadError &&
        checklists.map(checklist => {
          const isAddingItem = Boolean(addingItemIds[checklist.id])
          const isTogglingChecklist = Boolean(togglingChecklistIds[checklist.id])
          const isChecklistMutating = isAddingItem || isTogglingChecklist
          const itemDraft = itemDrafts[checklist.id] ?? ''
          const itemError = itemErrors[checklist.id] ?? ''
          const toggleError = toggleErrors[checklist.id] ?? ''

          return (
            <div
              key={checklist.id}
              data-checklist-id={checklist.id}
              aria-label={`Checklist ${checklist.title}`}
              aria-busy={isChecklistMutating}
              className="space-y-3 rounded-lg border p-3"
              style={{ borderColor: 'var(--clr-border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-medium">{checklist.title}</h4>
                <div className="flex items-center gap-2">
                  <span
                    data-checklist-progress={checklist.id}
                    className="text-xs font-semibold tabular-nums"
                  >
                    {`${checklist.progressPercentage}%`}
                  </span>
                  <button
                    type="button"
                    disabled
                    title="Sắp có"
                    aria-label={`Sửa checklist ${checklist.title}`}
                    className="rounded p-1 text-[var(--clr-text-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {/* TODO(BE): Cần API cập nhật tiêu đề checklist. */}
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {/* TODO(BE): Cần API xóa checklist của thẻ. */}
                  <button
                    type="button"
                    disabled
                    title="Sắp có"
                    aria-label={`Xóa checklist ${checklist.title}`}
                    className="rounded p-1 text-[var(--clr-text-muted)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div
                role="progressbar"
                aria-label={`Tiến độ ${checklist.title}`}
                aria-valuenow={checklist.progressPercentage}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full overflow-hidden rounded-full bg-slate-700/40"
              >
                <div
                  className="h-full bg-indigo-500 transition-all"
                  style={{ width: `${checklist.progressPercentage}%` }}
                />
              </div>

              {checklist.items.length > 0 && (
                <ul className="space-y-1.5">
                  {checklist.items.map(item => {
                    const isToggling = Boolean(togglingItemIds[item.id])
                    return (
                    <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <label className="flex min-w-0 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={item.isCompleted}
                          disabled={!editable || isChecklistMutating || isToggling}
                          onChange={event => {
                            void handleToggleItem(checklist.id, item.id, event.target.checked)
                          }}
                        />
                        <span className={`min-w-0 break-words ${item.isCompleted ? 'line-through opacity-75' : ''}`}>
                          {item.content}
                        </span>
                      </label>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" disabled title="Sắp có"
                          aria-label={`Sửa mục ${item.content}`}
                          className="rounded p-1 text-[var(--clr-text-muted)] disabled:cursor-not-allowed disabled:opacity-50">
                          {/* TODO(BE): Cần API cập nhật nội dung mục checklist. */}
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button type="button" disabled title="Sắp có"
                          aria-label={`Xóa mục ${item.content}`}
                          className="rounded p-1 text-[var(--clr-text-muted)] disabled:cursor-not-allowed disabled:opacity-50">
                          {/* TODO(BE): Cần API xóa mục checklist. */}
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                    )
                  })}
                </ul>
              )}

              {toggleError && (
                <p role="alert" className="text-sm text-rose-400">
                  {toggleError}
                </p>
              )}

              {editable && (
                <form
                  noValidate
                  className="space-y-2"
                  aria-busy={isAddingItem}
                  onSubmit={event => {
                    event.preventDefault()
                    void handleAddItem(checklist.id)
                  }}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Thêm mục vào ${checklist.title}`}
                      placeholder="Thêm một mục..."
                      className="label-input"
                      style={{ marginTop: 0 }}
                      disabled={isChecklistMutating}
                      value={itemDraft}
                      onChange={event =>
                        setItemDrafts(prev => ({ ...prev, [checklist.id]: event.target.value }))
                      }
                      onKeyDown={event => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void handleAddItem(checklist.id)
                        }
                      }}
                    />
                    <button
                      type="submit"
                      className="label-button shrink-0"
                      disabled={isChecklistMutating}
                    >
                      {isAddingItem ? 'Đang thêm...' : 'Thêm mục'}
                    </button>
                  </div>
                  {itemError && (
                    <p role="alert" className="text-sm text-rose-400">
                      {itemError}
                    </p>
                  )}
                </form>
              )}
            </div>
          )
        })}
    </section>
  )
}
