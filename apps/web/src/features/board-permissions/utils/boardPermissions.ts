import { BOARD_PERMISSION_MATRIX, BOARD_ROLES } from '../constants/boardPermission.constants'
import type { BoardAction, BoardRole } from '../types/boardPermission.types'

export function normalizeBoardRole(value: unknown): BoardRole | null {
  if (typeof value !== 'string') return null
  switch (value) {
    case 'Admin':
    case 'ADMIN':
      return 'ADMIN'
    case 'Member':
    case 'MEMBER':
      return 'MEMBER'
    case 'Observer':
    case 'OBSERVER':
      return 'OBSERVER'
    default:
      return null
  }
}

/** Chỉ chấp nhận đúng chuỗi role; mọi giá trị khác trả về null. */
export function parseBoardRole(value: unknown): BoardRole | null {
  return typeof value === 'string' && (BOARD_ROLES as readonly string[]).includes(value)
    ? (value as BoardRole)
    : null
}

/** Hàm thuần: role thiếu/không hợp lệ hoặc action lạ => false. */
export function canBoard(role: unknown, action: BoardAction): boolean {
  const parsed = parseBoardRole(role)
  if (!parsed) return false
  return BOARD_PERMISSION_MATRIX[parsed].includes(action)
}

