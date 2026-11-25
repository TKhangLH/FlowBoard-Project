import { fork, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'
import { z } from 'zod'
import pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { requirePbi046Database } from '../../api/tests/pbi046-disposable-guard.js'
import type { Board } from '../src/features/boards/types/board.types'

vi.mock('../src/dataMode', () => ({ isMockMode: () => false }))

// No skip path: direct execution without the disposable guard must fail closed.
const guard = requirePbi046Database(process.env)
let ids: { admin: string; member: string; observer: string; workspace: string; board: string; list: string; card: string }
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=', 'base64'))
let server: ChildProcess | undefined, pool: pg.Pool
let adapter: typeof import('../src/features/boards/attachments/attachmentApi')['realAttachmentAdapter']
let auth: typeof import('../src/features/auth/stores/useAuthStore')['useAuthStore']
let boards: typeof import('../src/features/boards/stores/useBoardStore')['useBoardStore']
let attachments: typeof import('../src/features/boards/attachments/attachmentStore')['useAttachmentStore']
let readBoard: typeof import('../src/features/boards/archive/archiveApi')['readActiveBoard']
let readActivity: typeof import('../src/features/boards/activity/activityApi')['getCardActivities']
let urls: typeof import('../src/features/boards/attachments/attachmentUrls')
let Views: () => React.ReactNode
const tokens: Record<string, string> = {}
const signal = () => new AbortController().signal
const file = () => new File([png], 'cover-synthetic.png', { type: 'image/png' })
function signIn(who: 'admin' | 'member' | 'observer') {
  auth.setState({ user: { id: ids[who], name: `${who} synthetic`, email: `${who}@example.invalid` },
    token: tokens[who], isAuthenticated: true })
}
const board = () => boards.getState().boards[0]
beforeAll(async () => {
  const base = `http://127.0.0.1:${process.env.PBI046_FE_API_PORT}`
  const ready = z.object({ type: z.literal('ready'), ids: z.object({
    admin: z.uuid(), member: z.uuid(), observer: z.uuid(), workspace: z.uuid(), board: z.uuid(), list: z.uuid(), card: z.uuid(),
  }), tokens: z.record(z.string(), z.string().min(1)) })
  server = fork(resolve('../api/.cache/pbi046-fe-server/web/integration/local-server.js'), [], {
    execArgv: [], env: process.env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  server.stderr?.pipe(process.stderr)
  await new Promise<void>((done, reject) => {
    const failed = () => reject(new Error('Disposable HTTP server failed to start (details withheld)'))
    server!.once('error', failed); server!.once('exit', failed)
    server!.on('message', message => {
      const result = ready.safeParse(message)
      if (result.success) {
        ids = result.data.ids; Object.assign(tokens, result.data.tokens)
        server!.removeListener('error', failed); server!.removeListener('exit', failed); done()
      } else {
        const progress = z.object({ type: z.literal('progress'), stage: z.enum(['identity', 'schema', 'app']) }).safeParse(message)
        if (progress.success) console.log('PBI-046 Node server:', progress.data.stage)
        else failed()
      }
    })
  })
  pool = new pg.Pool({ connectionString: guard.connectionString, ssl: false, max: 10 })
  expect((await pool.query('SELECT run_id FROM pbi046_disposable_marker')).rows).toEqual([{ run_id: guard.runId }])
  expect((await pool.query('SHOW cluster_name')).rows[0].cluster_name).toBe(`flowboard_pbi046_${guard.runId}`)
  console.log('PBI-046 integration: guarded Node HTTP server ready; loading frontend.')
  // Set the synthetic local base before importing the real frontend HTTP client.
  vi.stubEnv('VITE_API_URL', base)
  adapter = (await import('../src/features/boards/attachments/attachmentApi')).realAttachmentAdapter
  auth = (await import('../src/features/auth/stores/useAuthStore')).useAuthStore
  boards = (await import('../src/features/boards/stores/useBoardStore')).useBoardStore
  attachments = (await import('../src/features/boards/attachments/attachmentStore')).useAttachmentStore
  readBoard = (await import('../src/features/boards/archive/archiveApi')).readActiveBoard
  readActivity = (await import('../src/features/boards/activity/activityApi')).getCardActivities
  urls = await import('../src/features/boards/attachments/attachmentUrls')
  const { KanbanCard } = await import('../src/features/boards/components/KanbanCard')
  const { ListCardItem } = await import('../src/features/boards/list/ListCardItem')
  const { CardDetailsContext } = await import('../src/features/boards/labels/CardDetailsContext')
  Views = function RealViews() {
    const current = boards(state => state.boards[0])
    const list = current.lists[0], card = list.cards[0]
    return <CardDetailsContext.Provider value={{ board: current, openCard: () => {} }}>
      <ul><KanbanCard card={card} boardId={current.id} canUpdate /></ul>
      <ListCardItem card={card} list={list} board={current} />
    </CardDetailsContext.Provider>
  }
  console.log('PBI-046 integration: frontend ready.')
})
beforeEach(async () => {
  cleanup()
  await pool.query('TRUNCATE users CASCADE')
  await pool.query('TRUNCATE attachment_objects CASCADE')
  for (const who of ['admin', 'member', 'observer'] as const) {
    await pool.query('INSERT INTO users(id,full_name,email) VALUES($1,$2,$3)', [ids[who], `${who} synthetic`, `${who}@example.invalid`])
  }
  await pool.query("INSERT INTO workspaces(id,name,slug,owner_id) VALUES($1,'Synthetic','synthetic',$2)", [ids.workspace, ids.admin])
  await pool.query("INSERT INTO boards(id,workspace_id,name) VALUES($1,$2,'Synthetic')", [ids.board, ids.workspace])
  for (const [who, role] of [['admin', 'Admin'], ['member', 'Member'], ['observer', 'Observer']] as const) {
    await pool.query('INSERT INTO board_members(board_id,user_id,role) VALUES($1,$2,$3)', [ids.board, ids[who], role])
  }
  await pool.query("INSERT INTO lists(id,board_id,title) VALUES($1,$2,'Synthetic')", [ids.list, ids.board])
  await pool.query("INSERT INTO cards(id,list_id,title,position) VALUES($1,$2,'Synthetic cover','a0')", [ids.card, ids.list])
  signIn('member')
  const initial: Board = { id: ids.board, name: 'Synthetic', workspaceId: ids.workspace, role: 'Member', lists: await readBoard(ids.board) }
  boards.setState({ boards: [initial] })
})
afterAll(async () => {
  cleanup(); auth?.setState({ user: null, token: null, isAuthenticated: false })
  await pool?.end()
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise<void>(done => {
      server!.once('exit', () => done())
      if (server!.connected) server!.send({ type: 'stop' }); else server!.kill()
    })
  }
  vi.unstubAllEnvs()
})

describe('real frontend adapter → HTTP → disposable PostgreSQL → local storage', () => {
  it('preserves cover A after another session deletes B and PUT cover B returns ATTACHMENT_NOT_FOUND', async () => {
    const a = await adapter.upload(ids.card, file(), signal(), () => {})
    const b = await adapter.upload(ids.card, file(), signal(), () => {})
    await adapter.setCover(ids.card, a.id, signal())
    await attachments.getState().load(ids.board, ids.card)
    await adapter.delete(ids.card, b.id, signal())
    const requests = vi.spyOn(globalThis, 'fetch')
    try {
      expect(await attachments.getState().mutate(ids.board, ids.card, { kind: 'cover', attachmentId: b.id })).toBe(false)
      expect(attachments.getState().cards[ids.card]).toMatchObject({ needsRefresh: false,
        data: { coverAttachment: { id: a.id }, attachments: [{ id: a.id }] } })
      render(<Views />)
      await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(2))
      expect((await adapter.list(ids.card, signal())).coverAttachment?.id).toBe(a.id)
      expect(requests.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
    } finally { requests.mockRestore() }
  })
  it('uploads multipart with real progress, previews/downloads bytes, reconciles cover in both views and reads BE activities', async () => {
    const onSaved = vi.fn(), progress: number[] = []
    const uploaded = await adapter.upload(ids.card, file(), signal(), value => progress.push(value))
    expect(uploaded).toMatchObject({ cardId: ids.card, filename: 'cover-synthetic.png', sizeBytes: png.length,
      uploadedBy: { id: ids.member, name: 'member synthetic' }, isImage: true, isCover: false })
    expect(progress.length > 0).toBe(true)
    expect(progress.at(-1)).toBe(100)
    const preview = await urls.getAttachmentUrl(ids.card, uploaded.id, false, signal())
    const download = await urls.getAttachmentUrl(ids.card, uploaded.id, true, signal())
    expect(preview.url !== download.url).toBe(true)
    for (const [value, disposition] of [[preview, 'inline'], [download, 'attachment']] as const) {
      const response = await fetch(value.url)
      expect(response.status).toBe(200)
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(png)
      expect(response.headers.get('content-disposition')?.startsWith(disposition)).toBe(true)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
    expect(await attachments.getState().load(ids.board, ids.card)).toBe(true)
    expect(await attachments.getState().mutate(ids.board, ids.card, { kind: 'cover', attachmentId: uploaded.id }, onSaved)).toBe(true)
    render(<Views />)
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(2))
    await act(async () => { boards.setState({ boards: [{ ...board(), lists: await readBoard(ids.board) }] }) })
    expect(screen.getAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(2)
    await act(async () => { await attachments.getState().mutate(ids.board, ids.card, { kind: 'cover', attachmentId: null }, onSaved) })
    expect(screen.queryAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(0)
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(1)
    await act(async () => { await attachments.getState().mutate(ids.board, ids.card, { kind: 'cover', attachmentId: uploaded.id }, onSaved) })
    await waitFor(() => expect(screen.getAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(2))
    await act(async () => { await attachments.getState().mutate(ids.board, ids.card, { kind: 'delete', attachmentId: uploaded.id }, onSaved) })
    expect(screen.queryAllByAltText('Ảnh bìa: Synthetic cover')).toHaveLength(0)
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(0)
    expect(onSaved).toHaveBeenCalledOnce()
    expect((await readActivity(ids.card)).map(item => item.type).sort()).toEqual(['ATTACHMENT_ADDED', 'ATTACHMENT_REMOVED'])
    await expect(adapter.url(ids.card, uploaded.id, false, signal())).rejects.toMatchObject({ status: 404 })
    expect((await fetch(preview.url)).status).toBe(404)
  })
  it('enforces Observer/archive permissions over real HTTP and accepts nullable uploader/actor IDs', async () => {
    const uploaded = await adapter.upload(ids.card, file(), signal(), () => {})
    signIn('observer')
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(1)
    expect((await adapter.url(ids.card, uploaded.id, true, signal())).expiresIn).toBe(300)
    await expect(adapter.upload(ids.card, file(), signal(), () => {})).rejects.toMatchObject({ status: 403 })
    await expect(adapter.setCover(ids.card, uploaded.id, signal())).rejects.toMatchObject({ status: 403 })
    await expect(adapter.delete(ids.card, uploaded.id, signal())).rejects.toMatchObject({ status: 403 })
    await pool.query('DELETE FROM users WHERE id=$1', [ids.member])
    expect((await adapter.list(ids.card, signal())).attachments[0].uploadedBy.id).toBeNull()
    expect((await readActivity(ids.card))[0].actorId).toBeNull()
    signIn('admin')
    await pool.query('UPDATE cards SET is_archived=true WHERE id=$1', [ids.card])
    await expect(adapter.upload(ids.card, file(), signal(), () => {})).rejects.toMatchObject({ status: 403 })
    expect((await adapter.url(ids.card, uploaded.id, false, signal())).expiresIn).toBe(300)
  })
  it('surfaces BE content validation rather than accepting a spoofed client MIME', async () => {
    await expect(adapter.upload(ids.card, new File(['MZ synthetic'], 'forged.png', { type: 'image/png' }), signal(), () => {}))
      .rejects.toMatchObject({ status: 415 })
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(0)
    expect(await readActivity(ids.card)).toHaveLength(0)
  })
  it('checks upload, image decoding, download, both covers, reload, clear and delete in an isolated Chrome profile', async () => {
    const { verifyBrowser } = await import('./browser-smoke')
    await verifyBrowser(`http://127.0.0.1:${process.env.PBI046_FE_API_PORT}`, {
      boardId: ids.board, workspaceId: ids.workspace, cardId: ids.card, token: tokens.member,
      user: { id: ids.member, name: 'member synthetic', email: 'member@example.invalid' },
    })
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(0)
    expect((await readActivity(ids.card)).map(item => item.type).sort()).toEqual(['ATTACHMENT_ADDED', 'ATTACHMENT_REMOVED'])
  })
  it('activates image retry with native Enter/Space in List and Kanban without opening the card in Chrome', async () => {
    const { verifyBrowser } = await import('./browser-smoke')
    await verifyBrowser(`http://127.0.0.1:${process.env.PBI046_FE_API_PORT}`, {
      boardId: ids.board, workspaceId: ids.workspace, cardId: ids.card, token: tokens.member,
      user: { id: ids.member, name: 'member synthetic', email: 'member@example.invalid' },
    }, true)
    expect((await adapter.list(ids.card, signal())).attachments).toHaveLength(0)
  })
})
