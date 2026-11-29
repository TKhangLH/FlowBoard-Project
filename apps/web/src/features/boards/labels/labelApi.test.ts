import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { labelApi, toBoardLabel } from './labelApi'
import { useAuthStore } from '../../auth/stores/useAuthStore'

vi.mock('../../../dataMode', () => ({ isMockMode: () => false }))

const boardId = '00000000-0000-4000-8000-000000000001'
const labelId = '00000000-0000-4000-8000-000000000002'
const cardId = '00000000-0000-4000-8000-000000000003'

const labelRecord = {
  id: labelId,
  boardId,
  name: 'Bug',
  color: 'red',
  createdAt: '2026-11-14T00:00:00.000Z',
  updatedAt: '2026-11-14T00:00:00.000Z',
}

beforeEach(() => {
  useAuthStore.setState({ token: 'test-token', isAuthenticated: true })
})

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ token: null, isAuthenticated: false })
})

describe('labelApi client', () => {
  it('toBoardLabel normalizes color and properties correctly', () => {
    expect(toBoardLabel(labelRecord)).toEqual({
      id: labelId,
      name: 'Bug',
      color: 'red',
    })

    // Unknown color falls back to gray
    expect(toBoardLabel({ ...labelRecord, color: 'unknown-hex' })).toEqual({
      id: labelId,
      name: 'Bug',
      color: 'gray',
    })
    expect(toBoardLabel({ ...labelRecord, color: '#22C55E' }).color).toBe('#22c55e')
    expect(toBoardLabel({ ...labelRecord, color: 'sky-dark' }).color).toBe('sky-dark')
  })

  it('boardLabels fetches labels from GET /api/boards/:boardId/labels', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ data: [labelRecord] }),
    )
    vi.stubGlobal('fetch', fetcher)

    const result = await labelApi.boardLabels(boardId)
    expect(result).toEqual([{ id: labelId, name: 'Bug', color: 'red' }])
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/boards/${boardId}/labels`)
    expect(init.method).toBe('GET')
    expect(init.headers.get('Authorization')).toBe('Bearer test-token')
  })

  it('createLabel sends POST /api/boards/:boardId/labels with json payload', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ data: labelRecord }),
    )
    vi.stubGlobal('fetch', fetcher)

    const result = await labelApi.createLabel(boardId, { name: 'Bug', color: 'red' })
    expect(result).toEqual({ id: labelId, name: 'Bug', color: 'red' })
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/boards/${boardId}/labels`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify({ name: 'Bug', color: 'red' }))
  })

  it('updateLabel sends PATCH /api/boards/:boardId/labels/:labelId', async () => {
    const updated = { ...labelRecord, name: 'Fixed', color: 'green' }
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ data: updated }),
    )
    vi.stubGlobal('fetch', fetcher)

    const result = await labelApi.updateLabel(boardId, labelId, { name: 'Fixed', color: 'green' })
    expect(result).toEqual({ id: labelId, name: 'Fixed', color: 'green' })
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/boards/${boardId}/labels/${labelId}`)
    expect(init.method).toBe('PATCH')
    expect(init.body).toBe(JSON.stringify({ name: 'Fixed', color: 'green' }))
  })

  it('deleteLabel sends DELETE /api/boards/:boardId/labels/:labelId', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ message: 'Đã xóa nhãn thành công.' }),
    )
    vi.stubGlobal('fetch', fetcher)

    await labelApi.deleteLabel(boardId, labelId)
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/boards/${boardId}/labels/${labelId}`)
    expect(init.method).toBe('DELETE')
  })

  it('getCardLabels fetches card labels via GET /api/cards/:cardId/labels', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ data: [labelRecord] }),
    )
    vi.stubGlobal('fetch', fetcher)

    const result = await labelApi.getCardLabels(cardId)
    expect(result).toEqual([{ id: labelId, name: 'Bug', color: 'red' }])
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/cards/${cardId}/labels`)
    expect(init.method).toBe('GET')
  })

  it('assignLabel sends POST /api/cards/:cardId/labels', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ data: [labelRecord] }),
    )
    vi.stubGlobal('fetch', fetcher)

    const result = await labelApi.assignLabel(cardId, labelId)
    expect(result).toEqual([{ id: labelId, name: 'Bug', color: 'red' }])
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/cards/${cardId}/labels`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify({ labelId }))
  })

  it('unassignLabel sends DELETE /api/cards/:cardId/labels/:labelId', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ message: 'Đã gỡ nhãn khỏi thẻ thành công.' }),
    )
    vi.stubGlobal('fetch', fetcher)

    await labelApi.unassignLabel(cardId, labelId)
    const [path, init] = fetcher.mock.calls[0]
    expect(path).toBe(`/api/cards/${cardId}/labels/${labelId}`)
    expect(init.method).toBe('DELETE')
  })

  it('throws ApiError when response envelope is invalid', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({ invalid: true }),
    )
    vi.stubGlobal('fetch', fetcher)

    await expect(labelApi.boardLabels(boardId)).rejects.toThrow('Phản hồi dữ liệu nhãn từ máy chủ không hợp lệ.')
  })
})

