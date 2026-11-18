import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Plus } from 'lucide-react'
import { PageHeading } from '../../shared/components/PageHeading'
import { Modal } from '../../shared/components/Modal'
import { InviteMembersTrigger } from './InviteMembersTrigger'
import '../../index.css'

const states = [
  { label: 'Mặc định', className: '', status: 'idle' },
  { label: 'Di chuột', className: 'is-hover', status: 'idle' },
  { label: 'Bàn phím', className: 'is-focus', status: 'idle' },
  { label: 'Đang nhấn', className: 'is-active', status: 'idle' },
  { label: 'Vô hiệu hóa', className: '', status: 'idle', disabled: true },
  { label: 'Đang xử lý', className: '', status: 'loading' },
  { label: 'Lỗi yêu cầu', className: '', status: 'error' },
  { label: 'Hoàn tất', className: '', status: 'success' },
] as const

export function InviteMembersTriggerPreview() {
  const [dialog, setDialog] = useState<string | null>(null)
  return <main style={{ maxWidth: 1088, margin: '0 auto', padding: '40px 16px' }}>
    <div className="workspace-heading">
      <PageHeading title="Workspace thử nghiệm" description="Các bảng công việc và thành viên trong workspace." />
      <div className="workspace-heading-actions">
        <InviteMembersTrigger canInvite aria-haspopup="dialog" aria-expanded={dialog === 'Thành viên'} onClick={() => setDialog('Thành viên')} />
        <button type="button" className="workspace-create-board-button" onClick={() => setDialog('Tạo bảng mới')}>
          <Plus aria-hidden="true" /><span>Tạo bảng mới</span>
        </button>
      </div>
    </div>
    <section style={{ display: 'grid', gap: 20, marginTop: 32 }} aria-label="Trạng thái minh họa">
      <h2 style={{ fontSize: 18, fontWeight: 600 }}>Trạng thái nút</h2>
      <p style={{ color: 'var(--member-action-description)' }}>Dữ liệu minh họa, không gửi lời mời hoặc gọi API.</p>
      {states.map(state => <div key={state.label} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
        <span style={{ width: 112, fontSize: 14 }}>{state.label}</span>
        <InviteMembersTrigger canInvite className={state.className} status={state.status}
          disabled={'disabled' in state && state.disabled} onClick={() => setDialog('Thành viên')} />
      </div>)}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
        <span style={{ width: 112, fontSize: 14 }}>Chỉ xem</span>
        <InviteMembersTrigger canInvite={false} onClick={() => setDialog('Thành viên')} />
        <InviteMembersTrigger canInvite compact onClick={() => setDialog('Thành viên')} />
      </div>
    </section>
    {dialog && <Modal title={dialog} onClose={() => setDialog(null)}>
      <p>Bản xem trước tương tác, không thay đổi dữ liệu.</p>
    </Modal>}
  </main>
}

const previewRoot = document.querySelector('[data-hallmark-preview]')
if (previewRoot) createRoot(previewRoot).render(<InviteMembersTriggerPreview />)
