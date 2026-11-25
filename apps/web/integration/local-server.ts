import { randomBytes, randomUUID } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { join, dirname, basename, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import pg from 'pg'
import { buildApp } from '../../api/src/app.js'
import { readConfig } from '../../api/src/config.js'
import { createTokens } from '../../api/src/tokens.js'
import { createRepository } from '../../api/src/db/repository.js'
import { users } from '../../api/src/db/schema.js'
import { createAttachmentRepository } from '../../api/src/attachments/repository.js'
import { createAttachmentService } from '../../api/src/attachments/service.js'
import { LocalStorageProvider } from '../../api/src/attachments/storage.js'
import { createCardPostgresRepository } from '../../api/src/cards/card.repository.js'
import { createCardListReader } from '../../api/src/cards/card-list.js'
import { createActivityRepository } from '../../api/src/activities/activity.repository.js'
import { createDbBoardReaders } from '../../api/src/authorization/repository.js'
import { requirePbi046Database } from '../../api/tests/pbi046-disposable-guard.js'
import { createCurrentTable } from '../../api/tests/invitation.ddl.fixture.js'

const guard = requirePbi046Database(process.env)
const ids = { admin: randomUUID(), member: randomUUID(), observer: randomUUID(), workspace: randomUUID(),
  board: randomUUID(), list: randomUUID(), card: randomUUID() }
const pool = new pg.Pool({ connectionString: guard.connectionString, ssl: false, max: 10,
  options: '-c statement_timeout=15000 -c lock_timeout=5000' })
let app: Awaited<ReturnType<typeof buildApp>> | undefined
let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  await app?.close()
  await pool.end()
  if (process.connected) process.disconnect()
}
process.on('message', message => { if (message && typeof message === 'object' && 'type' in message && message.type === 'stop') void stop() })
process.on('disconnect', () => { void stop() })
async function start() {
  process.send?.({ type: 'progress', stage: 'identity' })
  const directory = process.env.PBI046_FE_TEMP
  if (!directory || await realpath(directory) !== directory || dirname(directory) !== await realpath(tmpdir())
    || !basename(directory).startsWith('flowboard-pbi046-')) throw new Error('Disposable storage scope required')
  const marker = (await pool.query('SELECT run_id FROM pbi046_disposable_marker')).rows
  const cluster = (await pool.query('SHOW cluster_name')).rows[0].cluster_name
  if (marker.length !== 1 || marker[0].run_id !== guard.runId || cluster !== `flowboard_pbi046_${guard.runId}`) {
    throw new Error('Disposable identity mismatch')
  }
  await createCurrentTable(pool, users)
  process.send?.({ type: 'progress', stage: 'schema' })
  for (const name of ['0002_workspace', '0003_board_children_schema', '0004_card_due_date', '0005_gigantic_bucky',
    '0006_views_schema_and_indexes', '0009_board_archive', '0014_card_attachments']) {
    await pool.query(await readFile(resolve('../api/drizzle', `${name}.sql`), 'utf8'))
  }
  const base = `http://127.0.0.1:${process.env.PBI046_FE_API_PORT}`
  process.send?.({ type: 'progress', stage: 'app' })
  const settings = readConfig({ NODE_ENV: 'test', DATABASE_URL: guard.connectionString,
    JWT_SECRET: randomBytes(48).toString('hex'), AUTH_ALLOWED_ORIGINS: base })
  const storage = new LocalStorageProvider(join(directory, 'files'), base)
  app = await buildApp({ config: settings, repo: createRepository(pool),
    passwords: { hash: async () => 'synthetic', verify: async () => false },
    attachmentService: createAttachmentService(createAttachmentRepository(pool), storage), localAttachmentStorage: storage,
    cardRepo: createCardPostgresRepository(pool), readCards: createCardListReader(pool),
    activityRepo: createActivityRepository(pool), boardRoleReader: createDbBoardReaders(pool).roles })
  app.get('/pbi046-check', async (_request, reply) => reply.type('text/html').send(
    '<!doctype html><html lang="vi"><meta charset="utf-8"><title>PBI-046 local</title><div id="root"></div><script type="module" src="/pbi046-browser.js"></script></html>'))
  app.get('/pbi046-browser.js', async (_request, reply) => reply.type('text/javascript').send(
    await readFile(resolve('node_modules/.cache/pbi046-browser/pbi046-browser.js'), 'utf8')))
  await app.listen({ port: Number(process.env.PBI046_FE_API_PORT), host: '127.0.0.1' })
  const tokens: Record<string, string> = {}
  for (const who of ['admin', 'member', 'observer'] as const) tokens[who] = (await createTokens(settings, () => new Date()).issue(ids[who])).accessToken
  // Synthetic credentials travel through private IPC, never stdout or a URL.
  process.send?.({ type: 'ready', ids, tokens })
}
void start().catch(async () => { process.send?.({ type: 'failed' }); await stop(); process.exitCode = 1 })
