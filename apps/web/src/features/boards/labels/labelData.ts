import { z } from 'zod'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import { useBoardStore } from '../stores/useBoardStore'
import type { Board, BoardCardItem, BoardLabel } from '../types/board.types'
import { normalizeLabelColor } from './labelColors'

export const labelSchema = z.object({
  name: z.string().trim().min(1, 'Tên nhãn không được để trống.'),
  color: z.string().refine(value => normalizeLabelColor(value) === value, 'Màu nhãn không hợp lệ.'),
})
export const canEditLabels = (board: Board) => canBoard(normalizeBoardRole(board.role), 'card:update')
export const labelsForCard = (board: Pick<Board, 'labels'>, card: BoardCardItem) =>
  (board.labels ?? []).filter(label => card.labelIds?.includes(label.id))
export const LABELS_UNSAVED = 'Thay đổi nhãn chưa lưu lên máy chủ (chỉ trên thiết bị này).'
type Result = { success: true } | { success: false; error: string }

/** Local data boundary. No network write or server-success claim until BE has a contract. */
function updateBoard(boardId: string, update: (board: Board) => Board | null): Result {
  const board = useBoardStore.getState().getBoardById(boardId)
  if (!board || !canEditLabels(board)) return { success: false, error: 'Bạn không có quyền chỉnh sửa nhãn.' }
  const next = update(board)
  if (!next) return { success: false, error: 'Không tìm thấy nhãn hoặc thẻ trong Board này.' }
  if (next !== board) useBoardStore.setState(state => ({
    boards: state.boards.map(item => item.id === boardId ? { ...next, labelsUnsaved: true } : item),
  }))
  return { success: true }
}

export const labelData = {
  save(boardId: string, input: unknown, labelId?: string): Result {
    const parsed = labelSchema.safeParse(input)
    if (!parsed.success) return { success: false, error: parsed.error.issues[0].message }
    return updateBoard(boardId, board => {
      const labels = board.labels ?? []
      if (labelId && !labels.some(label => label.id === labelId)) return null
      const label: BoardLabel = { ...parsed.data, id: labelId ?? `label-${crypto.randomUUID()}` }
      return { ...board, labels: labelId ? labels.map(item => item.id === labelId ? label : item) : [...labels, label] }
    })
  },
  remove(boardId: string, labelId: string): Result {
    return updateBoard(boardId, board => {
      if (!board.labels?.some(label => label.id === labelId)) return null
      return { ...board, labels: board.labels.filter(label => label.id !== labelId),
        lists: board.lists.map(list => ({ ...list, cards: list.cards.map(card => ({ ...card,
          labelIds: card.labelIds?.filter(id => id !== labelId),
        })) })) }
    })
  },
  assign(boardId: string, cardId: string, labelId: string, assigned: boolean): Result {
    return updateBoard(boardId, board => {
      const card = board.lists.flatMap(list => list.cards).find(item => item.id === cardId)
      if (!card || !board.labels?.some(label => label.id === labelId)) return null
      const ids = new Set(card.labelIds ?? [])
      if (ids.has(labelId) === assigned) return board
      if (assigned) ids.add(labelId)
      else ids.delete(labelId)
      return { ...board, lists: board.lists.map(list => ({ ...list,
        cards: list.cards.map(item => item.id === cardId ? { ...item, labelIds: [...ids] } : item),
      })) }
    })
  },
}
