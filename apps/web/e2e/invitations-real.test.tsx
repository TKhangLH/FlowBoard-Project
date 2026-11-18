import { randomUUID, webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { URL as NodeURL } from 'node:url'
import pg from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../api/src/app'
import { createRepository } from '../../api/src/db/repository'
import { createWorkspaceRepository } from '../../api/src/repository'
import { createBoardOperationsRepository } from '../../api/src/authorization/operations.repository'
import { createCardAssigneePostgresRepository } from '../../api/src/cards/card.assignees.repository'
import { createInvitationService } from '../../api/src/invitations/service'
import { users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts } from '../../api/src/db/schema'
import { config } from '../../api/tests/helpers'
import { emailConfig } from '../../api/tests/email.fixture'
import { createCurrentTable } from '../../api/tests/invitation.ddl.fixture'
import { requirePbi045Database } from '../../api/tests/pbi045-disposable-guard'
import { PayloadCipher, payloadContext } from '../../api/src/email/crypto'
import { createTokens } from '../../api/src/tokens'

/** Real HTTP -> production Fastify services -> isolated PostgreSQL, no response stubs.
 * jsdom supplies the React DOM; this suite does not claim real-browser clipboard/focus QA.
 */
describe.skipIf(process.env.PBI045_ALLOW_DISPOSABLE !== 'true')('PBI-045 FE + real HTTP + disposable PostgreSQL', () => {
  let app: FastifyInstance
  let pool: pg.Pool
  let api: typeof import('../src/features/invitations/invitationApi').invitationApi
  let auth: typeof import('../src/features/auth/stores/useAuthStore').useAuthStore
  let Modal: typeof import('../src/features/invitations/InviteMembersModal').InviteMembersModal
  let App: typeof import('../src/App').default
  const ids = { admin: randomUUID(), guest: randomUUID(), owner: randomUUID(), member: randomUUID() }
  const workspaceId = randomUUID(), boardId = randomUUID()
  const scope = { type: 'board', id: boardId } as const
  const mail = emailConfig()
  const syntheticPassword = 'Synthetic-Pass42!'
  let address = ''
  const networkFetch = globalThis.fetch
  const failures: string[] = []

  beforeAll(async () => {
    // Fastify/Jose run in this process too; jsdom's Crypto lacks Node subtle.
    vi.stubGlobal('crypto', webcrypto)
    // Jose checks Uint8Array identity; keep backend buffers in Node's realm.
    vi.stubGlobal('Uint8Array', Object.getPrototypeOf(Buffer.prototype).constructor)
    await createTokens(config(), () => new Date()).issue(ids.admin)
    const guarded = requirePbi045Database(process.env)
    pool = new pg.Pool({ connectionString: guarded.connectionString, ssl: false })
    expect((await pool.query('SELECT run_id FROM pbi045_disposable_marker')).rows).toEqual([{ run_id: guarded.runId }])
    expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi045_${guarded.runId}`)
    for (const table of [users, workspaces, workspaceMembers, boards, boardMembers, refreshTokens, loginAttempts]) await createCurrentTable(pool, table)
    await pool.query(await readFile(new NodeURL('../../api/drizzle/0007_email_jobs.sql', import.meta.url), 'utf8'))
    await pool.query(await readFile(new NodeURL('../../api/drizzle/0008_invitations.sql', import.meta.url), 'utf8'))
    app = await buildApp({ config: config(), repo: createRepository(pool),
      logger: true, logStream: { write(line) {
        const entry = JSON.parse(line)
        if (entry.event === 'request_failed') failures.push(`${entry.step}:${entry.code}`)
      } },
      invitationService: createInvitationService(pool, mail), workspaceRepo: createWorkspaceRepository(drizzle(pool)),
      boardOperationsRepo: createBoardOperationsRepository(pool), cardAssigneeRepo: createCardAssigneePostgresRepository(pool),
      passwords: { hash: async value => `synthetic:${value}`, verify: async (value, hash) => hash === `synthetic:${value}` },
    })
    address = await app.listen({ host: '127.0.0.1', port: 0 })
    // Node fetch does not add the Origin header that browsers send for these
    // cross-origin requests. Supply it, while retaining actual network I/O.
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      headers.set('Origin', 'http://localhost:5173')
      // Browser fetch resolves relative paths against the app origin; Node does not.
      const resolved = new NodeURL(typeof input === 'string' ? input : input instanceof Request ? input.url : input.href, address)
      if (resolved.origin !== address) throw new Error('Integration transport must stay on the disposable API origin')
      return networkFetch(resolved.href, { ...init, headers })
    })
    vi.stubEnv('VITE_API_URL', address)
    // MODE=integration means normal fetch, not the repository's test-mode mock API.
    vi.stubEnv('MODE', 'integration')
    ;({ invitationApi: api } = await import('../src/features/invitations/invitationApi'))
    ;({ useAuthStore: auth } = await import('../src/features/auth/stores/useAuthStore'))
    ;({ InviteMembersModal: Modal } = await import('../src/features/invitations/InviteMembersModal'))
    ;({ default: App } = await import('../src/App'))
    const { isMockMode } = await import('../src/dataMode')
    expect(isMockMode()).toBe(false)
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function(this: HTMLDialogElement) { this.open = true } })
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function(this: HTMLDialogElement) { this.open = false } })
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  })
  const login = async (who = 'admin') => {
    const succeeded = await auth.getState().login({ email: `${who}@example.invalid`, password: syntheticPassword })
    expect(succeeded, `${auth.getState().errorMessage ?? ''}; ${failures.join(',')}`).toBe(true)
  }
  const mountModal = async (target = scope) => {
    render(<StrictMode><Modal scope={target} name="Synthetic Board" onClose={() => {}} /></StrictMode>)
    await screen.findByText('admin@example.invalid')
    await waitFor(() => expect((screen.getByText('Gửi lời mời') as HTMLButtonElement).disabled).toBe(false))
  }
  async function emailToken(recipient: string) {
    const job = (await pool.query(`SELECT id,job_type AS type,recipient,expires_at AS "expiresAt",idempotency_key AS "idempotencyKey",payload_ciphertext
      FROM email_jobs WHERE recipient=$1`, [recipient])).rows[0]
    return (new PayloadCipher(mail.payloadKey).decrypt(job.payload_ciphertext, payloadContext(job)) as { token: string }).token
  }
  beforeEach(async () => {
    cleanup(); localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, '', '/')
    auth.setState({ user: null, token: null, isAuthenticated: false, isLoading: false, errorMessage: null, errorCode: null })
    await pool.query('TRUNCATE users, email_jobs CASCADE')
    for (const [who, id] of Object.entries(ids)) await drizzle(pool).insert(users).values({ id, fullName: `Synthetic ${who}`, email: `${who}@example.invalid`, passwordHash: `synthetic:${syntheticPassword}` })
    await drizzle(pool).insert(workspaces).values({ id: workspaceId, name: 'Synthetic Workspace', slug: 'synthetic', ownerId: ids.owner })
    await drizzle(pool).insert(workspaceMembers).values([{ workspaceId, userId: ids.owner, role: 'OWNER' }, { workspaceId, userId: ids.admin, role: 'ADMIN' }])
    await drizzle(pool).insert(boards).values({ id: boardId, workspaceId, name: 'Synthetic Board' })
    await drizzle(pool).insert(boardMembers).values([{ boardId, userId: ids.admin, role: 'Admin' }, { boardId, userId: ids.member, role: 'Member' }])
    await login()
  })
  afterEach(() => cleanup())
  afterAll(async () => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); await app?.close(); await pool?.end() })

  it('submits batch, sees actual pending, handles atomic 409, changes role and confirms revoke', async () => {
    await mountModal()
    const input = screen.getByLabelText('Email (tối đa 50)')
    fireEvent.change(input, { target: { value: ' GUEST@example.invalid;second@example.invalid' } })
    fireEvent.submit(input.closest('form')!)
    await screen.findByText('guest@example.invalid')
    expect((await pool.query('SELECT count(*)::int AS n FROM email_jobs')).rows[0].n).toBe(2)
    const role = screen.getByLabelText('Vai trò lời mời guest@example.invalid')
    const row = role.closest('li')!
    await waitFor(() => expect((role as HTMLSelectElement).disabled).toBe(false))
    fireEvent.change(role, { target: { value: 'Observer' } }); fireEvent.click(within(row).getByText('Lưu'))
    await waitFor(async () => expect((await api.list(scope)).find(invite => invite.email === 'guest@example.invalid')?.role).toBe('Observer'))
    await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false))
    fireEvent.change(input, { target: { value: 'third@example.invalid;member@example.invalid' } }); fireEvent.submit(input.closest('form')!)
    await screen.findByText('Email này đã là thành viên của Board (member@example.invalid)')
    expect((await pool.query('SELECT count(*)::int AS n FROM invitations')).rows[0].n).toBe(2)
    fireEvent.click(within(row).getByText('Thu hồi lời mời')); fireEvent.click(screen.getByText('Xác nhận'))
    await waitFor(() => expect(screen.queryByText('guest@example.invalid')).toBeNull())
    expect((await api.list(scope)).map(invite => invite.email)).toEqual(['second@example.invalid'])
  })
  it('creates a real share URL and preserves its role on public preview; revoked URL returns 410', async () => {
    await mountModal()
    fireEvent.change(screen.getByLabelText('Vai trò lời mời'), { target: { value: 'Observer' } })
    fireEvent.click(screen.getByText('Tạo link mời'))
    const field = await screen.findByLabelText('Link mời') as HTMLInputElement
    const token = new URL(field.value).searchParams.get('token')!
    expect(await api.preview(token)).toMatchObject({ name: 'Synthetic Board', role: 'Observer' })
    const pending = await api.list(scope)
    expect(pending[0]).not.toHaveProperty('inviteUrl')
    await api.revoke(scope, pending[0].id)
    await expect(api.preview(token)).rejects.toMatchObject({ status: 410 })
  })
  it.each(['login', 'register'])('continues %s from email invite and opens Board without Workspace membership', async mode => {
    const email = mode === 'login' ? 'guest@example.invalid' : 'new@example.invalid'
    await api.email(scope, [email], 'Observer')
    const token = await emailToken(email)
    auth.setState({ user: null, token: null, isAuthenticated: false })
    window.history.replaceState(null, '', mode === 'login' ? `/invite/${token}` : `/invitations/accept?token=${token}`)
    render(<StrictMode><App /></StrictMode>)
    await screen.findByRole('heading', { name: 'Đăng nhập' })
    expect(window.location.href).not.toContain(token)
    if (mode === 'register') {
      fireEvent.click(screen.getByRole('button', { name: 'Đăng ký', exact: true }))
      fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: 'Synthetic New' } })
    }
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('Mật khẩu', { exact: true }), { target: { value: syntheticPassword } })
    if (mode === 'register') fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: syntheticPassword } })
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!)
    await screen.findByRole('heading', { name: 'Synthetic Board' })
    expect(window.location.pathname).toBe(`/boards/${boardId}`)
    const userId = auth.getState().user!.id
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [userId])).rows).toEqual([{ role: 'Observer' }])
    expect((await pool.query('SELECT * FROM workspace_members WHERE user_id=$1', [userId])).rows).toHaveLength(0)
    expect(sessionStorage.getItem('flowboard-pending-invitation')).toBeNull()
    expect((await pool.query('SELECT status FROM invitations')).rows).toEqual([{ status: 'accepted' }])
  })
  it('Workspace ADMIN invites MEMBER, cannot remove peers, and accept opens the Workspace', async () => {
    const ws = { type: 'workspace', id: workspaceId } as const
    render(<Modal scope={ws} name="Synthetic Workspace" onClose={() => {}} />)
    await screen.findByText('admin@example.invalid')
    expect(screen.queryByText('Xóa khỏi Workspace')).toBeNull()
    const role = screen.getByLabelText('Vai trò lời mời')
    expect(within(role).getAllByRole('option').map(option => option.textContent)).toEqual(['MEMBER'])
    const link = await api.link(ws, 'MEMBER')
    cleanup(); await login('guest')
    window.history.replaceState(null, '', new URL(link.inviteUrl).pathname + new URL(link.inviteUrl).search)
    render(<StrictMode><App /></StrictMode>)
    await waitFor(() => expect(window.location.pathname).toBe(`/workspaces/${workspaceId}`))
    await screen.findByRole('heading', { name: 'Synthetic Workspace' })
    expect((await pool.query('SELECT role FROM workspace_members WHERE user_id=$1', [ids.guest])).rows).toEqual([{ role: 'MEMBER' }])
  })
  it('updates and removes Board members through the modal with confirmation, protecting self Admin', async () => {
    await mountModal()
    expect(screen.queryByLabelText('Vai trò của admin@example.invalid')).toBeNull()
    const field = screen.getByLabelText('Vai trò của member@example.invalid')
    fireEvent.change(field, { target: { value: 'Observer' } })
    const row = field.closest('li')!
    fireEvent.click(within(row).getByText('Lưu vai trò'))
    await screen.findByText('Đã đổi vai trò thành viên.')
    await waitFor(() => expect((within(row).getByText('Xóa khỏi Board') as HTMLButtonElement).disabled).toBe(false))
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [ids.member])).rows).toEqual([{ role: 'Observer' }])
    fireEvent.click(within(row).getByText('Xóa khỏi Board'))
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [ids.member])).rows).toHaveLength(1)
    fireEvent.click(screen.getByText('Xác nhận'))
    await waitFor(() => expect(screen.queryByText('member@example.invalid')).toBeNull())
    expect((await pool.query('SELECT role FROM board_members WHERE user_id=$1', [ids.member])).rows).toHaveLength(0)
  })
  it('rejects a mismatched email account and Board Member invitation calls against real policy', async () => {
    await api.email(scope, ['guest@example.invalid'], 'Member')
    const token = await emailToken('guest@example.invalid')
    await login('member')
    await expect(api.email(scope, ['other@example.invalid'], 'Member')).rejects.toMatchObject({ status: 403 })
    window.history.replaceState(null, '', `/invite/${token}`)
    render(<StrictMode><App /></StrictMode>)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBeTruthy()
    expect(screen.getByText('Dùng tài khoản khác')).toBeTruthy()
    expect((await pool.query('SELECT status FROM invitations')).rows).toEqual([{ status: 'pending' }])
    cleanup(); await login('guest')
    await api.accept(token)
    await expect(api.preview(token)).rejects.toMatchObject({ status: 410 })
  })
})
