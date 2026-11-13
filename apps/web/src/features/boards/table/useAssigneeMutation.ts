import { useEffect, useRef, useState } from 'react'
import { assigneeApi } from '../assignees/assigneeApi'
import { publishAssigneeChange } from '../assignees/assigneeChanges'
import { canAssignMembers } from '../assignees/assigneeData'
import { useBoardStore } from '../stores/useBoardStore'
import type { TableCard } from './tableApi'

export function useAssigneeMutation(boardId: string) {
  const board = useBoardStore(state => state.getBoardById(boardId))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const active = useRef(true)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  async function move(card: TableCard, source: string | null, target: string | null) {
    if (busy.current || !board || !canAssignMembers(board) || source === target) return
    if (target === null && card.assignees.length > 1) {
      setError('Thẻ có nhiều người phụ trách. Hãy bỏ gán từng người để giữ đúng các phân công khác.')
      return
    }
    busy.current = true
    setPending(true)
    setError(null)
    try {
      // POST is additive. Add the destination before deleting only the source.
      // Publish every confirmed step, including a partially completed move.
      if (target && !card.assignees.some(person => person.userId === target)) {
        const result = await assigneeApi.toggle(card.id, target, true)
        publishAssigneeChange(boardId, card.id, result)
      }
      if (source) {
        const result = await assigneeApi.toggle(card.id, source, false)
        publishAssigneeChange(boardId, card.id, result)
      }
    } catch {
      if (active.current) setError('Không thể hoàn tất cập nhật người phụ trách. Các bước đã thành công sẽ được tải lại; vui lòng kiểm tra và thử lại.')
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }
  async function remove(card: TableCard, userId: string) {
    if (busy.current || !board || !canAssignMembers(board)) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      const result = await assigneeApi.toggle(card.id, userId, false)
      publishAssigneeChange(boardId, card.id, result)
    } catch {
      if (active.current) setError('Không thể bỏ gán người phụ trách. Vui lòng thử lại.')
    } finally {
      busy.current = false
      if (active.current) setPending(false)
    }
  }
  return { canEdit: Boolean(board && canAssignMembers(board)), pending, error, move, remove }
}
