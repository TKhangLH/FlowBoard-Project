import { z } from 'zod'
import { ApiError } from '../../../api'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'

export interface ChecklistItemDto {
  id: string
  checklistId: string
  content: string
  isCompleted: boolean
  position: number
  createdAt: string
  updatedAt: string
}

export interface ChecklistSummaryDto {
  totalItems: number
  completedItems: number
  progressPercentage: number
}

export interface ChecklistDto {
  id: string
  cardId: string
  title: string
  position: number
  totalItems: number
  completedItems: number
  progressPercentage: number
  items: ChecklistItemDto[]
  createdAt: string
  updatedAt: string
}

export interface CardChecklistsSummaryDto {
  totalChecklists: number
  totalItems: number
  completedItems: number
  progressPercentage: number
}

export interface CardChecklistsResponseDto {
  cardId: string
  summary: CardChecklistsSummaryDto
  checklists: ChecklistDto[]
}

export interface ChecklistItemUpdateResponseDto {
  item: ChecklistItemDto
  checklistSummary: ChecklistSummaryDto
}

export const CHECKLIST_TITLE_MAX_LENGTH = 255
export const CHECKLIST_ITEM_MAX_LENGTH = 500

export const checklistTitleSchema = z
  .string()
  .trim()
  .min(1, 'Tiêu đề không được để trống.')
  .max(CHECKLIST_TITLE_MAX_LENGTH, `Tiêu đề không vượt quá ${CHECKLIST_TITLE_MAX_LENGTH} ký tự.`)

export const checklistItemContentSchema = z
  .string()
  .trim()
  .min(1, 'Nội dung mục không được để trống.')
  .max(CHECKLIST_ITEM_MAX_LENGTH, `Nội dung không vượt quá ${CHECKLIST_ITEM_MAX_LENGTH} ký tự.`)

export const canEditChecklists = (board: Board): boolean =>
  canBoard(normalizeBoardRole(board.role), 'card:update')

export const CHECKLIST_ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: 'Không đủ quyền thực hiện thao tác.',
  UNAUTHENTICATED: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
  CARD_NOT_FOUND: 'Không tìm thấy thẻ.',
  CHECKLIST_NOT_FOUND: 'Không tìm thấy danh sách kiểm tra.',
  CHECKLIST_ITEM_NOT_FOUND: 'Không tìm thấy mục kiểm tra.',
  INTERNAL_ERROR: 'Đã xảy ra lỗi trong quá trình xử lý danh sách kiểm tra. Vui lòng thử lại sau.',
}

export const CHECKLIST_NETWORK_ERROR = 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
export const CHECKLIST_FALLBACK_ERROR = 'Đã xảy ra lỗi trong quá trình xử lý danh sách kiểm tra. Vui lòng thử lại sau.'

export function checklistErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR' && error.message) {
      return error.message
    }
    if (error.code && CHECKLIST_ERROR_MESSAGES[error.code]) {
      return CHECKLIST_ERROR_MESSAGES[error.code]
    }
    if (error.status === 403) return CHECKLIST_ERROR_MESSAGES.FORBIDDEN
    if (error.status === 401) return CHECKLIST_ERROR_MESSAGES.UNAUTHENTICATED
    if (error.message) return error.message
    return CHECKLIST_FALLBACK_ERROR
  }
  if (error instanceof TypeError) {
    return CHECKLIST_NETWORK_ERROR
  }
  return CHECKLIST_FALLBACK_ERROR
}
