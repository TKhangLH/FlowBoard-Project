import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dataMode from './dataMode'
import { apiRequest } from './api'

describe('apiRequest', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses the server message when a JSON error body is returned without a content-type header', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({
          error: { code: 'SERVICE_UNAVAILABLE', message: 'Máy chủ đang bảo trì' },
        }), {
          status: 502,
          headers: {},
        }),
      ),
    )

    await expect(apiRequest('/api/workspaces')).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Máy chủ đang bảo trì',
      status: 502,
    })
  })

  it('preserves the domain error code for List, Card, and Label responses', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({
          error: {
            code: 'LIST_NOT_EMPTY',
            message: 'Danh sách vẫn còn thẻ',
            details: { cardCount: 2 },
          },
        }), { status: 409 }),
      ),
    )

    await expect(apiRequest('/api/boards/board-id/lists/list-id', {
      method: 'DELETE',
    })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Danh sách vẫn còn thẻ',
      status: 409,
      code: 'LIST_NOT_EMPTY',
      details: { cardCount: 2 },
    })
  })

  it('reads the access token from the standard refresh envelope and retries once', async () => {
    vi.spyOn(dataMode, 'isMockMode').mockReturnValue(false)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { code: 'UNAUTHENTICATED', message: 'Expired' },
      }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: { accessToken: 'refreshed-token' },
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: ['workspace'] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const onAccessToken = vi.fn()

    await expect(apiRequest<{ data: string[] }>('/api/workspaces', {}, { onAccessToken }))
      .resolves.toEqual({ data: ['workspace'] })
    expect(onAccessToken).toHaveBeenCalledWith('refreshed-token')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(new Headers(fetchMock.mock.calls[2][1]?.headers).get('Authorization'))
      .toBe('Bearer refreshed-token')
  })
})
