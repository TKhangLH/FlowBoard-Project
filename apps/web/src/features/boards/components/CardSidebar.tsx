import { CalendarDays, CheckSquare, Image, Paperclip, Tag, UserRound } from 'lucide-react'
import type { Ref } from 'react'
import '../board-controls.css'

export type CardSection = 'members' | 'labels' | 'dueDate' | 'checklists' | 'attachments' | 'cover'

const actions = [
  { section: 'members', label: 'Thành viên', ariaLabel: 'Mở danh sách thành viên', icon: UserRound },
  { section: 'labels', label: 'Nhãn', icon: Tag },
  { section: 'dueDate', label: 'Ngày hết hạn', ariaLabel: 'Mở ngày hết hạn', icon: CalendarDays },
  { section: 'checklists', label: 'Checklist', icon: CheckSquare },
  { section: 'attachments', label: 'Đính kèm', icon: Paperclip },
  { section: 'cover', label: 'Ảnh bìa', icon: Image },
] as const

export function CardSidebar({ onFocusSection, coverAnchorRef, coverOpen, coverAvailable }: {
  onFocusSection: (section: CardSection) => void
  coverAnchorRef: Ref<HTMLButtonElement>
  coverOpen: boolean
  coverAvailable: boolean
}) {
  return <aside className="card-add-toolbar flex flex-wrap gap-2" aria-label="Thêm vào thẻ">
    {actions.map(({ section, label, icon: Icon, ...action }) =>
      <button key={section} ref={section === 'cover' ? coverAnchorRef : undefined} type="button"
        className="board-tool-button"
        aria-label={'ariaLabel' in action ? action.ariaLabel : label}
        aria-haspopup={section === 'cover' ? 'dialog' : undefined}
        aria-expanded={section === 'cover' ? coverOpen : undefined}
        disabled={section === 'cover' && !coverAvailable}
        onClick={() => onFocusSection(section)}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}
      </button>)}
  </aside>
}
