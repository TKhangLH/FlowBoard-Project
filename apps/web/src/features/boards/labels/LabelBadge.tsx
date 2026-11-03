import type { BoardLabel } from '../types/board.types'
import { LABEL_COLORS } from './labelData'

export function LabelBadge({ label }: { label: BoardLabel }) {
  const color = LABEL_COLORS[label.color]
  return <span data-label-id={label.id} data-label-color={label.color}
    className="inline-flex max-w-full items-center rounded px-2 py-1 text-xs font-semibold [overflow-wrap:anywhere]"
    style={{ backgroundColor: color.background, color: color.text }}>
    {label.name}<span className="sr-only"> · {color.name}</span>
  </span>
}
