import { z } from 'zod'
import type { Board, BoardList } from '../types/board.types'
import { canBoard, normalizeBoardRole } from '../../board-permissions'

export const DUE_DATE_UNSAVED = 'Hạn chót chưa lưu lên máy chủ (chỉ trên thiết bị này).'
export const DUE_DATE_ERROR = 'Vui lòng chọn ngày và giờ thực tế hợp lệ.'
const isoSchema = z.iso.datetime({ offset: true })
const pickerSchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) })
const pad = (value: number) => String(value).padStart(2, '0')

export function dueTimestamp(value: unknown): number | null {
  if (!isoSchema.safeParse(value).success) return null
  const timestamp = Date.parse(value as string)
  return Number.isFinite(timestamp) ? timestamp : null
}

/** Parse picker components in browser local time; reject normalization and DST gaps. */
export function parseDueDate(input: unknown): string | null {
  const parsed = pickerSchema.safeParse(input)
  if (!parsed.success) return null
  const [year, month, day] = parsed.data.date.split('-').map(Number)
  const [hour, minute] = parsed.data.time.split(':').map(Number)
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  const date = new Date(0)
  date.setHours(0, 0, 0, 0)
  date.setFullYear(year, month - 1, day)
  date.setHours(hour, minute, 0, 0)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute) return null
  return date.toISOString()
}

export function dueDatePickerValues(value: unknown): { date: string; time: string } {
  const timestamp = dueTimestamp(value)
  if (timestamp === null) return { date: '', time: '' }
  const date = new Date(timestamp)
  return { date: `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}` }
}

export function formatDueDate(value: unknown): string | null {
  const { date, time } = dueDatePickerValues(value)
  if (!date) return null
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year} ${time}`
}

// No completion metadata exists yet. Do not infer completion from column position.
export const isDoneList = (list?: BoardList) => {
  const title = list?.title.trim().toLowerCase()
  return title === 'done' || title === 'hoàn thành'
}
export const canEditDueDate = (board: Board) => canBoard(normalizeBoardRole(board.role), 'card:update')
export const isOverdue = (value: unknown, done: boolean, now: number) => {
  const timestamp = dueTimestamp(value)
  return timestamp !== null && !done && now > timestamp
}
