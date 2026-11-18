// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  calculateRescheduledDueDate,
  formatLocalIsoWithOffset,
  isPastDate,
  mapCardToCalendarEvent,
} from './calendarUtils'
import type { CalendarCard } from './calendarTypes'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const createMockCard = (extra: Partial<CalendarCard> = {}): CalendarCard => ({
  id: uuid(1),
  title: 'Thẻ kiểm thử',
  listId: uuid(100),
  listTitle: 'Cần làm',
  position: 'a0',
  dueDate: null,
  assignees: [],
  labels: [],
  ...extra,
})

describe('calendarUtils', () => {
  describe('formatLocalIsoWithOffset', () => {
    it('UT-CAL-001: định dạng ngày giờ kèm timezone offset theo chuẩn ISO 8601', () => {
      const date = new Date(2026, 10, 15, 14, 30, 45) // 15/11/2026 14:30:45 local
      const formatted = formatLocalIsoWithOffset(date)

      // Regex matches YYYY-MM-DDTHH:mm:ss+HH:mm or -HH:mm
      expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
      expect(formatted).toContain('2026-11-15T14:30:45')
    })

    it('UT-CAL-002: xử lý chính xác mốc nửa đêm 00:00:00 và pad số 0', () => {
      const midnight = new Date(2026, 0, 5, 0, 0, 0) // 05/01/2026 00:00:00
      const formatted = formatLocalIsoWithOffset(midnight)

      expect(formatted).toMatch(/^2026-01-05T00:00:00[+-]\d{2}:\d{2}$/)
    })
  })

  describe('calculateRescheduledDueDate', () => {
    it('UT-CAL-003: bảo toàn giờ và phút của thẻ cũ khi chuyển sang ngày mới', () => {
      const oldDate = new Date(2026, 10, 10, 15, 45, 0)
      const oldIso = oldDate.toISOString()
      const targetDate = new Date(2026, 10, 18)

      const resultIso = calculateRescheduledDueDate(oldIso, targetDate)
      const resultDate = new Date(resultIso)

      expect(resultDate.getFullYear()).toBe(2026)
      expect(resultDate.getMonth()).toBe(10)
      expect(resultDate.getDate()).toBe(18)
      expect(resultDate.getHours()).toBe(oldDate.getHours())
      expect(resultDate.getMinutes()).toBe(oldDate.getMinutes())
    })

    it('UT-CAL-004: đặt giờ mặc định 09:00 khi thẻ cũ không có hạn chót (null hoặc invalid)', () => {
      const targetDate = new Date(2026, 10, 25)

      // When oldIso is null
      const resultNull = calculateRescheduledDueDate(null, targetDate)
      const dateNull = new Date(resultNull)
      expect(dateNull.getDate()).toBe(25)
      expect(dateNull.getHours()).toBe(9)
      expect(dateNull.getMinutes()).toBe(0)

      // When oldIso is invalid string
      const resultInvalid = calculateRescheduledDueDate('invalid-date', targetDate)
      const dateInvalid = new Date(resultInvalid)
      expect(dateInvalid.getDate()).toBe(25)
      expect(dateInvalid.getHours()).toBe(9)
    })
  })

  describe('mapCardToCalendarEvent', () => {
    it('UT-CAL-005: ánh xạ màu sự kiện theo trạng thái hạn chót và danh sách', () => {
      const card = createMockCard({
        dueDate: '2026-11-20T10:00:00.000Z',
        labels: [{ id: uuid(201), name: 'Ưu tiên', color: 'red' }],
      })

      const event = mapCardToCalendarEvent(card)

      expect(event.id).toBe(card.id)
      expect(event.title).toBe(card.title)
      expect(event.start).toBe(card.dueDate)
      expect(event.textColor).toBe('#ffffff')
      expect(event.extendedProps).toEqual({
        card,
        listTitle: 'Cần làm',
        assignees: [],
        labels: card.labels,
      })
    })

    it('UT-CAL-006: xác định màu theo danh sách hoàn thành và mức độ gấp của hạn chót', () => {
      const doneCard = createMockCard({
        listTitle: 'Hoàn thành',
        dueDate: '2026-11-25T10:00:00.000Z',
      })
      const eventDone = mapCardToCalendarEvent(doneCard)
      expect(eventDone.backgroundColor).toBe('#15803d')
      expect(eventDone.textColor).toBe('#ffffff')

      const normalCard = createMockCard({
        listTitle: 'Cần làm',
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
      })
      const eventNormal = mapCardToCalendarEvent(normalCard)
      expect(eventNormal.backgroundColor).toBe('#4b5563')
    })

    it('UT-CAL-007: trả start undefined khi thẻ chưa có dueDate', () => {
      const card = createMockCard({ dueDate: null })
      const event = mapCardToCalendarEvent(card)

      expect(event.id).toBe(card.id)
      expect(event.start).toBeUndefined()
    })

    it('UT-CAL-008: nhận diện allDay = true khi mốc thời gian là 00:00:00', () => {
      const card = createMockCard({ dueDate: '2026-11-15T00:00:00.000Z' })
      const event = mapCardToCalendarEvent(card)

      expect(event.allDay).toBe(true)
    })
  })

  describe('isPastDate', () => {
    it('UT-CAL-009: trả về true nếu targetDate là ngày hôm qua (hoặc trước đó)', () => {
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      expect(isPastDate(yesterday)).toBe(true)
    })

    it('UT-CAL-010: trả về false nếu targetDate là hôm nay bất kể giờ phút', () => {
      const todayEarly = new Date()
      todayEarly.setHours(0, 0, 1)
      expect(isPastDate(todayEarly)).toBe(false)

      const todayLate = new Date()
      todayLate.setHours(23, 59, 59)
      expect(isPastDate(todayLate)).toBe(false)
    })

    it('UT-CAL-011: trả về false nếu targetDate là ngày trong tương lai', () => {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      expect(isPastDate(tomorrow)).toBe(false)

      const nextYear = new Date()
      nextYear.setFullYear(nextYear.getFullYear() + 1)
      expect(isPastDate(nextYear)).toBe(false)
    })
  })
})
