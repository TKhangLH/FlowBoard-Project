import type { BoardCardItem } from '../types/board.types'

interface KanbanCardProps {
  card: BoardCardItem
}

/** Thẻ tĩnh, chưa có hành vi bấm nên không có hover/cursor pointer. */
export function KanbanCard({ card }: KanbanCardProps) {
  return (
    <li className="rounded-lg border border-[#2a3342] bg-[#1c2430] p-3 text-sm leading-snug text-gray-100 shadow-[0_1px_2px_rgba(0,0,0,0.25)] [overflow-wrap:anywhere]">
      {card.title}
    </li>
  )
}
