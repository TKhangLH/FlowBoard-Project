import { z } from 'zod'
import { ApiError } from '../../../api'
import { canBoard, normalizeBoardRole } from '../../board-permissions'
import type { Board } from '../types/board.types'

export interface CommentAuthorDto {
  id: string
  fullName: string
  email: string
  avatarUrl: string | null
  initials: string
}

export interface CardCommentDto {
  id: string
  cardId: string
  content: string
  contentHtml?: string
  mentions?: CommentMention[]
  isEdited: boolean
  createdAt: string
  updatedAt: string
  author: CommentAuthorDto
}

export interface CommentDeleteResponseDto {
  success: boolean
}

export const COMMENT_CONTENT_MAX_LENGTH = 2000

export const commentContentSchema = z
  .string()
  .trim()
  .min(1, 'Nội dung bình luận không được để trống.')
  .max(COMMENT_CONTENT_MAX_LENGTH, `Nội dung bình luận không vượt quá ${COMMENT_CONTENT_MAX_LENGTH} ký tự.`)

export const mentionSelectionSchema = z.object({
  userId: z.string().min(1).nullable(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
}).strict()
export type MentionSelection = z.infer<typeof mentionSelectionSchema>
export const commentMentionSchema = mentionSelectionSchema.extend({
  displayName: z.string(),
  isActive: z.boolean(),
})
export type CommentMention = z.infer<typeof commentMentionSchema>
export const mentionSuggestionSchema = z.object({ id: z.string().min(1), fullName: z.string().min(1) })
export type MentionSuggestion = z.infer<typeof mentionSuggestionSchema>

export const commentRequestSchema = z.object({
  content: commentContentSchema,
  mentions: z.array(mentionSelectionSchema).max(100).optional(),
}).strict().superRefine(({ content, mentions }, ctx) => {
  let end = 0
  for (const mention of [...(mentions ?? [])].sort((a, b) => a.start - b.start)) {
    const token = content.slice(mention.start, mention.end)
    if (mention.start < end || mention.end <= mention.start || mention.end > content.length
      || !token.startsWith('@') || !token.slice(1).trim() || /[\n\r<>]/.test(token)) {
      ctx.addIssue({ code: 'custom', message: 'Vị trí mention không hợp lệ.', path: ['mentions'] })
    }
    end = mention.end
  }
})

// Demo cards use local IDs; the server remains responsible for validating UUIDs.
export const cardCommentSchema: z.ZodType<CardCommentDto> = z.object({
  id: z.string().min(1),
  cardId: z.string().min(1),
  content: z.string(),
  contentHtml: z.string().optional(),
  mentions: z.array(commentMentionSchema).optional(),
  isEdited: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  author: z.object({
    id: z.string().min(1),
    fullName: z.string(),
    email: z.string(),
    avatarUrl: z.string().nullable(),
    initials: z.string(),
  }),
})

export function getInitials(nameOrEmail: string): string {
  if (!nameOrEmail || typeof nameOrEmail !== 'string') return ''
  const trimmed = nameOrEmail.trim()
  if (!trimmed) return ''

  if (!trimmed.includes(' ')) {
    const prefix = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed
    return prefix.slice(0, 2).toUpperCase()
  }

  const parts = trimmed.split(/\s+/).filter(Boolean)
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase()
  }
  const firstChar = parts[0][0]
  const lastChar = parts[parts.length - 1][0]
  return `${firstChar}${lastChar}`.toUpperCase()
}

export function formatCommentTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatRelativeCommentTime(isoString: string, now = Date.now()): string {
  const timestamp = Date.parse(isoString)
  if (Number.isNaN(timestamp)) return isoString

  const elapsedSeconds = Math.round((timestamp - now) / 1000)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['week', 60 * 60 * 24 * 7],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
    ['second', 1],
  ]
  const [unit, secondsPerUnit] = units.find(([, size]) => Math.abs(elapsedSeconds) >= size) ?? ['second', 1]
  return new Intl.RelativeTimeFormat('vi-VN', { numeric: 'auto' }).format(
    Math.round(elapsedSeconds / secondsPerUnit),
    unit,
  )
}

export const canWriteComments = (board: Board): boolean =>
  canBoard(normalizeBoardRole(board.role), 'card:update')

export const canManageOwnComment = (
  board: Board,
  comment: CardCommentDto,
  currentUserId?: string | null,
): boolean => canWriteComments(board) && Boolean(currentUserId) && comment.author.id === currentUserId

export const COMMENT_ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: 'Không đủ quyền thực hiện thao tác.',
  UNAUTHENTICATED: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
  CARD_NOT_FOUND: 'Không tìm thấy thẻ.',
  COMMENT_NOT_FOUND: 'Không tìm thấy bình luận.',
  INTERNAL_ERROR: 'Đã xảy ra lỗi trong quá trình xử lý bình luận. Vui lòng thử lại sau.',
}

export const COMMENT_NETWORK_ERROR = 'Không thể kết nối máy chủ. Hãy kiểm tra mạng rồi thử lại.'
export const COMMENT_FALLBACK_ERROR = 'Đã xảy ra lỗi trong quá trình xử lý bình luận. Vui lòng thử lại sau.'

export function commentErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR' && error.message) {
      return error.message
    }
    if (error.code === 'FORBIDDEN' && error.message) {
      return error.message
    }
    if (error.code && COMMENT_ERROR_MESSAGES[error.code]) {
      return COMMENT_ERROR_MESSAGES[error.code]
    }
    if (error.status === 403) return COMMENT_ERROR_MESSAGES.FORBIDDEN
    if (error.status === 401) return COMMENT_ERROR_MESSAGES.UNAUTHENTICATED
    if (error.message) return error.message
    return COMMENT_FALLBACK_ERROR
  }
  if (error instanceof TypeError) {
    return COMMENT_NETWORK_ERROR
  }
  return COMMENT_FALLBACK_ERROR
}
