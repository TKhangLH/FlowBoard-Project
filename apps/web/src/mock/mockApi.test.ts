import { describe, expect, it } from 'vitest'
import { mockApiRequest } from './mockApi'

describe('mockApiRequest', () => {
  it('serves demo login and workspace data, including workspace creation', async () => {
    const login = await mockApiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'demo@flowboard.local', password: 'demo123' }),
    })
    expect(login.status).toBe(200)
    expect(await login.json()).toMatchObject({
      user: { id: 'mock-user-1', email: 'demo@flowboard.local' },
      accessToken: 'flowboard-local-mock-token',
    })

    const initialWorkspaces = await mockApiRequest('/api/workspaces', {})
    expect((await initialWorkspaces.json()).data).toHaveLength(2)

    const createdWorkspace = await mockApiRequest('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Workspace mới',
        slug: 'workspace-moi',
        description: 'Workspace kiểm thử',
      }),
    })
    expect(createdWorkspace.status).toBe(201)
    expect(await createdWorkspace.json()).toMatchObject({
      data: {
        id: expect.stringMatching(/^ws-mock-/),
        name: 'Workspace mới',
        slug: 'workspace-moi',
        role: 'OWNER',
      },
    })
  })

  it('rejects invalid demo login and unsupported endpoints explicitly', async () => {
    const login = await mockApiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'wrong@example.invalid', password: 'wrong' }),
    })
    expect(login.status).toBe(401)

    const unsupported = await mockApiRequest('/api/boards', {})
    expect(unsupported.status).toBe(501)
  })
})
