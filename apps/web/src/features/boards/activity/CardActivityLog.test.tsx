// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CardActivityLog } from './CardActivityLog'
import { getCardActivities } from './activityApi'
import { activityFixture } from '../../../mock/activityFixture'
import * as dataMode from '../../../dataMode'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { useBoardStore } from '../stores/useBoardStore'
import { MOCK_BOARDS } from '../data/mockBoards'
import { mockDueDateId } from '../../../mock/dueDateIds'
import { mockApiRequest } from '../../../mock/mockApi'

const cardId = '01900000-0000-4000-8000-000000000020'
const otherId = '01900000-0000-4000-8000-000000000021'
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
function deferred() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}
beforeEach(() => {
  vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
  useAuthStore.setState({ token: 'synthetic-activity-token', user: null, isAuthenticated: true })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('activity log contract and UI (simulated transport)', () => {
  it('renders all five historical contents, actors and timestamps in server order', async () => {
    const entries = activityFixture(cardId)
    const fetcher = vi.fn().mockResolvedValue(json({ data: entries }))
    vi.stubGlobal('fetch', fetcher)
    render(<CardActivityLog cardId={cardId} />)
    expect(screen.getByRole('status', { name: 'Đang tải hoạt động' })).toBeTruthy()
    await screen.findByText(entries[0].content)
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(5)
    entries.forEach((entry, index) => {
      expect(within(rows[index]).getByText(entry.content)).toBeTruthy()
      expect(within(rows[index]).getByText(entry.actorName)).toBeTruthy()
      expect(rows[index].querySelector('time')?.dateTime).toBe(entry.createdAt)
    })
    expect(rows[3].textContent).toContain("từ 'Thiết kế giao diện Đăng nhập' thành 'Thiết kế UI đăng nhập'")
    expect(rows[4].textContent).toContain("đã tạo thẻ 'Thiết kế giao diện Đăng nhập'")
    expect(fetcher.mock.calls[0][0]).toBe(`/api/cards/${cardId}/activities?limit=100`)
    expect(fetcher.mock.calls[0][1].method).toBe('GET')
    expect(new Headers(fetcher.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer synthetic-activity-token')
    expect(screen.queryByRole('button', { name: /Tải thêm/ })).toBeNull()
  })

  it.each([404, 403, 500])('shows %s failure without fake logs and retries to empty state', async status => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ error: { code: 'SYNTHETIC_ERROR', message: 'Failure' } }, status))
      .mockResolvedValueOnce(json({ data: [] }))
    vi.stubGlobal('fetch', fetcher)
    render(<CardActivityLog cardId={cardId} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.queryByText('Chưa có hoạt động.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(await screen.findByText('Chưa có hoạt động.')).toBeTruthy()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('discards a late response when changing cards, even if transport ignores abort', async () => {
    const old = deferred()
    const next = deferred()
    const fetcher = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise)
    vi.stubGlobal('fetch', fetcher)
    const view = render(<CardActivityLog cardId={cardId} />)
    view.rerender(<CardActivityLog cardId={otherId} />)
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true)
    await act(async () => { next.resolve(json({ data: [] })) })
    expect(screen.getByText('Chưa có hoạt động.')).toBeTruthy()
    await act(async () => { old.resolve(json({ data: activityFixture(cardId) })) })
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('clears previously displayed logs immediately when switching to a pending card', async () => {
    const next = deferred()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ data: activityFixture(cardId) })).mockReturnValueOnce(next.promise))
    const view = render(<CardActivityLog cardId={cardId} />)
    await screen.findByText(activityFixture(cardId)[0].content)
    view.rerender(<CardActivityLog cardId={otherId} />)
    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.getByRole('status')).toBeTruthy()
    await act(async () => { next.resolve(json({ data: [] })) })
  })

  it.each([{ data: activityFixture(otherId) }, { data: [{}] }, { activities: [] }])('rejects invalid or wrong-card payloads', async payload => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(payload)))
    await expect(getCardActivities(cardId)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('shows network failures with retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    render(<CardActivityLog cardId={cardId} />)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy()
  })

  it('renders actor avatar image when actorAvatarUrl is provided, and fallback initials when null', async () => {
    const customEntries = [
      {
        ...activityFixture(cardId)[0],
        actorName: 'Nguyen Van A',
        actorAvatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      },
      {
        ...activityFixture(cardId)[1],
        actorName: 'Tran Thi B',
        actorAvatarUrl: null,
      },
    ]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ data: customEntries })))
    render(<CardActivityLog cardId={cardId} />)
    await screen.findByText(customEntries[0].content)

    const img = screen.getByRole('img', { name: /Avatar Nguyen Van A/i }).querySelector('img')
    expect(img).toBeTruthy()
    expect(img?.getAttribute('src')).toContain('data:image/png;base64')

    const fallback = screen.getByRole('img', { name: /Avatar Tran Thi B/i })
    expect(fallback.textContent).toContain('TB')
  })

  it('serves the fixed BDD fixture only in mock mode through the shared client', async () => {
    vi.mocked(dataMode.isMockMode).mockReturnValue(true)
    useBoardStore.setState({ boards: structuredClone(MOCK_BOARDS) })
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const entries = await getCardActivities('mvp-c1')
    expect(entries).toEqual(activityFixture(mockDueDateId('mvp-c1')))
    expect(await getCardActivities('mvp-c2')).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('mock endpoint follows limit bounds, default and read permissions', async () => {
    useBoardStore.setState({ boards: structuredClone(MOCK_BOARDS).map(board => ({ ...board, role: 'Observer' })) })
    const path = `/api/cards/${mockDueDateId('mvp-c1')}/activities`
    const init = { method: 'GET', headers: { Authorization: 'Bearer synthetic' } }
    expect((await (await mockApiRequest(path, init)).json()).data).toHaveLength(5)
    expect((await (await mockApiRequest(`${path}?limit=2`, init)).json()).data).toEqual(activityFixture(mockDueDateId('mvp-c1')).slice(0, 2))
    for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'offset=5']) {
      expect((await mockApiRequest(`${path}?${query}`, init)).status).toBe(400)
    }
    expect((await mockApiRequest(path, { method: 'GET' })).status).toBe(401)
    expect((await mockApiRequest(`/api/cards/${otherId}/activities`, init)).status).toBe(404)
  })
})
