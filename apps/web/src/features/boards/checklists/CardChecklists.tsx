import { useCallback, useEffect, useRef, useState } from 'react'
import type { Board, BoardCardItem } from '../types/board.types'
import {
  canEditChecklists,
  checklistErrorMessage,
  checklistItemContentSchema,
  checklistTitleSchema,
  type ChecklistDto,
} from './checklist'
import { checklistApi } from './checklistApi'

export function CardChecklists({ board, card }: { board: Board; card: BoardCardItem }) {
  return <CardChecklistsContent key={card.id} board={board} cardId={card.id} />
}

function CardChecklistsContent({ board, cardId }: { board: Board; cardId: string }) {
  const editable = canEditChecklists(board)

  const [checklists, setChecklists] = useState<ChecklistDto[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [showCreateForm, setShowCreateForm] = useState(false)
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
      setShowCreateForm(false)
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

  return (
    <section
      aria-label="Danh sách kiểm tra của thẻ"
      className="mt-6 space-y-4 border-t pt-4"
      style={{ borderColor: 'var(--clr-border-subtle)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Danh sách kiểm tra</h3>
        {editable && !showCreateForm && (
          <button
            type="button"
            className="label-button"
            onClick={() => {
              setCreateError('')
              setShowCreateForm(true)
            }}
          >
            Thêm Checklist
          </button>
        )}
      </div>

      {editable && showCreateForm && (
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
                setShowCreateForm(false)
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
        <p role="status" className="text-sm">
          Đang tải danh sách kiểm tra...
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

      {!loading && !loadError && checklists.length === 0 && (
        <p className="text-sm">Thẻ chưa có danh sách kiểm tra.</p>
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
                <span
                  data-checklist-progress={checklist.id}
                  className="text-xs font-semibold tabular-nums"
                >
                  {`${checklist.progressPercentage}%`}
                </span>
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
                      <li key={item.id} className="flex items-center gap-2 text-sm">
                        <label className="flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.isCompleted}
                            disabled={!editable || isChecklistMutating || isToggling}
                            onChange={event => {
                              void handleToggleItem(checklist.id, item.id, event.target.checked)
                            }}
                          />
                          <span className={item.isCompleted ? 'line-through opacity-75' : ''}>
                            {item.content}
                          </span>
                        </label>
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
