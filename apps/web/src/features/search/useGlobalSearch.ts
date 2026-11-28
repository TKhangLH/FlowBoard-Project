import { useCallback, useEffect, useRef, useState } from 'react'
import { searchApi } from './searchApi'
import { searchConfig } from './searchConfig'
import { normalizeSearchQuery, searchItemKey, searchQuerySchema, type SearchAdapter, type SearchResult } from './searchSchema'

type SearchState = { status: 'idle' | 'loading' | 'success' | 'error'; result: SearchResult | null }
const idle: SearchState = { status: 'idle', result: null }

export function useGlobalSearch(open: boolean, adapter: SearchAdapter = searchApi) {
  const [input, setInputState] = useState('')
  const [composing, setComposingState] = useState(false)
  const [activation, setActivation] = useState(0)
  const [state, setState] = useState<SearchState>(idle)
  const controller = useRef<AbortController | null>(null)
  const version = useRef(0)
  const pending = useRef(false)
  const failedPage = useRef(1)
  const query = normalizeSearchQuery(input)
  const valid = searchQuerySchema.safeParse(input).success
  const cancel = useCallback(() => {
    version.current++
    controller.current?.abort()
    pending.current = false
  }, [])
  const reset = useCallback(() => { cancel(); setState(idle); failedPage.current = 1 }, [cancel])
  // Native dialogs can restore focus in the same batch that closed search.
  // A fresh activation must restart debounce even if `open` ends up unchanged.
  const activate = useCallback(() => {
    if (controller.current?.signal.aborted) setActivation(value => value + 1)
  }, [])
  const setInput = (value: string) => { reset(); setInputState(value) }
  const setComposing = (value: boolean) => { reset(); setComposingState(value) }
  const run = useCallback(async (q: string, page: number) => {
    if (pending.current) return
    cancel()
    const started = version.current
    const request = new AbortController()
    controller.current = request
    pending.current = true
    failedPage.current = page
    setState(previous => ({ ...previous, status: 'loading' }))
    try {
      const result = await adapter({ q, type: 'all', page, limit: searchConfig.pageSize }, request.signal)
      if (request.signal.aborted || started !== version.current) return
      setState(previous => {
        const items = new Map((page === 1 ? [] : previous.result?.items ?? []).map(item => [searchItemKey(item), item]))
        result.items.forEach(item => items.set(searchItemKey(item), item))
        return { status: 'success', result: { ...result, items: [...items.values()] } }
      })
    } catch {
      if (!request.signal.aborted && started === version.current) setState(previous => ({ ...previous, status: 'error' }))
    } finally {
      if (started === version.current) pending.current = false
    }
  }, [adapter, cancel])
  useEffect(() => {
    cancel()
    if (!open || !valid || composing || !searchConfig.enabled) return
    const timer = window.setTimeout(() => { void run(query, 1) }, searchConfig.debounceMs)
    return () => { window.clearTimeout(timer); cancel() }
  }, [query, input, open, valid, composing, run, cancel, activation])
  useEffect(() => cancel, [cancel])
  const allowed = open && valid && !composing && searchConfig.enabled
  return { input, setInput, composing, setComposing, query, valid, reset, activate, ...(open && !composing ? state : idle),
    retry: () => { if (allowed) void run(query, failedPage.current) },
    loadMore: () => {
      const pagination = state.result?.pagination
      if (allowed && state.status === 'success' && pagination && pagination.page < pagination.totalPages) void run(query, pagination.page + 1)
    },
  }
}
