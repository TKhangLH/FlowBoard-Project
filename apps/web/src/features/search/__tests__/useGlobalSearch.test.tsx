// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalSearch } from '../useGlobalSearch'
import { searchConfig } from '../searchConfig'
import type { SearchAdapter, SearchResult } from '../searchSchema'
import { boardHit, cardHit, deferred, result } from './fixtures'

beforeEach(() => { vi.useFakeTimers(); searchConfig.enabled = true })
afterEach(() => { cleanup(); vi.useRealTimers(); searchConfig.enabled = true })
const tick = async (ms = 300) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

describe('debounced search lifecycle', () => {
  it('does not request whitespace, short, overlong or composing input; normalizes before sending', async () => {
    const adapter = vi.fn<SearchAdapter>().mockResolvedValue(result())
    const hook = renderHook(() => useGlobalSearch(true, adapter))
    for (const input of [' ', 'x', '😀'.repeat(101), 'e\u0301']) {
      act(() => hook.result.current.setInput(input)); await tick()
    }
    expect(adapter).not.toHaveBeenCalled()
    act(() => { hook.result.current.setComposing(true); hook.result.current.setInput('thiết kế') })
    await tick(600)
    expect(adapter).not.toHaveBeenCalled()
    act(() => hook.result.current.setComposing(false))
    await tick(299)
    expect(adapter).not.toHaveBeenCalled()
    await tick(1)
    expect(adapter.mock.calls[0][0].q).toBe('thiết kế')
  })
  it('debounces rapid typing and resets old pages immediately on query change', async () => {
    const adapter = vi.fn<SearchAdapter>().mockResolvedValue(result())
    const hook = renderHook(() => useGlobalSearch(true, adapter))
    act(() => hook.result.current.setInput('th'))
    await tick(150)
    act(() => hook.result.current.setInput('thiet ke'))
    await tick(299)
    expect(adapter).not.toHaveBeenCalled()
    await tick(1)
    expect(hook.result.current.result?.items).toHaveLength(2)
    act(() => hook.result.current.setInput('khac'))
    expect(hook.result.current.result).toBeNull()
    await tick()
    expect(adapter.mock.calls.map(call => call[0].page)).toEqual([1, 1])
  })
  it('aborts old requests and ignores success/error responses arriving out of order', async () => {
    const first = deferred<SearchResult>(), second = deferred<SearchResult>()
    const adapter = vi.fn<SearchAdapter>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const hook = renderHook(() => useGlobalSearch(true, adapter))
    act(() => hook.result.current.setInput('first')); await tick()
    expect(hook.result.current.status).toBe('loading')
    act(() => hook.result.current.setInput('second'))
    expect(adapter.mock.calls[0][1].aborted).toBe(true)
    await tick()
    await act(async () => second.resolve(result([cardHit])))
    await act(async () => first.resolve(result([boardHit])))
    expect(hook.result.current.result?.items).toEqual([cardHit])
    const failing = deferred<SearchResult>()
    adapter.mockReturnValueOnce(failing.promise).mockResolvedValueOnce(result([]))
    act(() => hook.result.current.setInput('third')); await tick()
    act(() => hook.result.current.setInput('fourth')); await tick()
    await act(async () => failing.reject(new Error('old failure')))
    expect(hook.result.current.status).toBe('success')
    expect(hook.result.current.result?.items).toEqual([])
  })
  it('retries the failed shared page, prevents parallel load-more and deduplicates by type/id', async () => {
    const more = deferred<SearchResult>()
    const adapter = vi.fn<SearchAdapter>().mockResolvedValueOnce(result([boardHit], 1, 21))
      .mockRejectedValueOnce(new Error('page two')).mockReturnValueOnce(more.promise)
    const hook = renderHook(() => useGlobalSearch(true, adapter))
    act(() => hook.result.current.setInput('thiet')); await tick()
    await act(async () => hook.result.current.loadMore())
    expect(hook.result.current.status).toBe('error')
    expect(hook.result.current.result?.items).toEqual([boardHit])
    act(() => { hook.result.current.retry(); hook.result.current.retry(); hook.result.current.loadMore() })
    expect(adapter).toHaveBeenCalledTimes(3)
    await act(async () => more.resolve(result([boardHit, cardHit], 2, 21)))
    expect(hook.result.current.result?.items).toEqual([boardHit, cardHit])
    expect(adapter.mock.calls.map(call => call[0].page)).toEqual([1, 2, 2])
  })
  it('cancels on close/unmount and does no work while disabled', async () => {
    const late = deferred<SearchResult>()
    const adapter = vi.fn<SearchAdapter>().mockReturnValue(late.promise)
    const hook = renderHook(({ open }) => useGlobalSearch(open, adapter), { initialProps: { open: true } })
    act(() => hook.result.current.setInput('query')); await tick()
    hook.rerender({ open: false })
    expect(adapter.mock.calls[0][1].aborted).toBe(true)
    await act(async () => late.resolve(result()))
    expect(hook.result.current.result).toBeNull()
    searchConfig.enabled = false
    hook.rerender({ open: true }); await tick()
    expect(adapter).toHaveBeenCalledOnce()
    hook.unmount()
  })
})
