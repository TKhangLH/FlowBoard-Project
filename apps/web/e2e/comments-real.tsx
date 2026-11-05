import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { isMockMode } from '../src/dataMode'
import { useAuthStore } from '../src/features/auth/stores/useAuthStore'
import { CardComments } from '../src/features/boards/comments/CardComments'
import { KanbanCard } from '../src/features/boards/components/KanbanCard'
import { CardDetailsContext } from '../src/features/boards/labels/CardDetailsContext'
import { Modal } from '../src/shared/components/Modal'
import { fixtureSchema, loadRealFixture, type FixtureIds } from './comments-real.fixture'
import '../src/index.css'

const storageKey = 'fe018-owned-fixture-ids'
const emptyIds: FixtureIds = { workspaceId: '', boardId: '', listId: '', cardId: '' }
function storedIds(): FixtureIds {
  try {
    const parsed = fixtureSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'))
    return parsed.success ? parsed.data : emptyIds
  } catch { return emptyIds }
}

export function Harness() {
  const user = useAuthStore(state => state.user)
  const [ids, setIds] = useState(storedIds)
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fixture, setFixture] = useState<Awaited<ReturnType<typeof loadRealFixture>> | null>(null)
  const [opened, setOpened] = useState(false)
  const active = fixture?.user === user ? fixture : null

  return <main className="mx-auto max-w-3xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">FE018 — harness HTTP thật</h1>
    <p>Chỉ dùng với môi trường đã được xác minh chỉ chứa dữ liệu tổng hợp. Không có mock hoặc chặn response.</p>
    <p>Đăng nhập tài khoản thử nghiệm tại <a className="underline" href="/" target="_blank" rel="noreferrer">trang chính cùng origin</a>, rồi tải lại harness. Không nhập token/cookie vào đây.</p>
    <p>Fixture phải do lượt kiểm thử này sở hữu. Vận hành xác minh quan hệ workspace → board → list → card trước khi kết nối.</p>
    <form className="space-y-3" onSubmit={async event => {
      event.preventDefault()
      if (pending) return
      setPending(true); setError(''); setFixture(null); setOpened(false)
      try {
        const loaded = await loadRealFixture(ids, confirmed)
        sessionStorage.setItem(storageKey, JSON.stringify(loaded.ids))
        setFixture(loaded)
      } catch {
        // Do not render transport payloads, session contents or credential values.
        setError('Chưa kết nối được fixture. Kiểm tra xác nhận môi trường, UUID, phiên đăng nhập và HTTP status trong Network; không sao chép header xác thực.')
      } finally { setPending(false) }
    }}>
      {Object.keys(emptyIds).map(key => <label key={key} className="block">
        {key} (UUID fixture)
        <input className="label-input" required disabled={pending} value={ids[key as keyof FixtureIds]}
          onChange={event => {
            setIds({ ...ids, [key]: event.target.value.trim() }); setFixture(null); setOpened(false)
          }} />
      </label>)}
      <label className="block"><input type="checkbox" checked={confirmed} disabled={pending}
        onChange={event => { setConfirmed(event.target.checked); setFixture(null); setOpened(false) }} />{' '}
        Vận hành đã xác minh DB chỉ chứa dữ liệu tổng hợp, quan hệ fixture và quyền tài khoản.</label>
      <button className="label-button" disabled={pending || !confirmed || !user}>
        {pending ? 'Đang xác minh fixture...' : 'Kết nối fixture qua HTTP thật'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
    {active && <CardDetailsContext.Provider value={{ board: active.board, openCard: () => setOpened(true) }}>
      <p role="status">Đã đọc metadata và comments từ BE. Role do BE trả: {active.board.role}.</p>
      <ul><KanbanCard card={active.card} /></ul>
      {opened && <Modal title={`Chi tiết thẻ: ${active.card.title}`} onClose={() => setOpened(false)}>
        <CardComments board={active.board} card={active.card} />
      </Modal>}
    </CardDetailsContext.Provider>}
    <p>Harness dùng KanbanCard, Modal và CardComments production; không mount các tính năng khác trong chi tiết thẻ. Chỉ UUID fixture được giữ trong sessionStorage. Sau F5 phải xác nhận và kết nối lại để đọc BE mới.</p>
  </main>
}

createRoot(document.getElementById('root')!).render(
  import.meta.env.DEV && !isMockMode() ? <Harness /> : <p>Harness chỉ dùng ở dev, không dùng mock mode.</p>,
)
