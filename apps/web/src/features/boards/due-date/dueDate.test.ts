import { describe, expect, it } from 'vitest'
import { dueDatePickerValues, dueTimestamp, formatDueDate, isDoneList, isOverdue, parseDueDate } from './dueDate'

describe('due date validation and browser local timezone conversion', () => {
  it.each([
    {}, { date: '', time: '' }, { date: '2026-12-30', time: '' }, { date: '', time: '17:00' },
    { date: '30/12/2026', time: '17:00' }, { date: '2026-02-29', time: '17:00' },
    { date: '2026-04-31', time: '17:00' }, { date: '2026-13-01', time: '17:00' },
    { date: '2026-00-01', time: '17:00' }, { date: '2026-01-00', time: '17:00' },
    { date: '0000-01-01', time: '17:00' }, { date: '2026-01-01', time: '24:00' },
    { date: '2026-01-01', time: '17:60' }, { date: '2026-01-01', time: '17:00:30' },
  ])('rejects missing or impossible picker value %j without normalizing', input => {
    expect(parseDueDate(input)).toBeNull()
  })
  it.each(['2026-12-30', '2026-07-01', '2024-02-29', '2020-01-01', '0099-01-01'])('round trips local day/time %s, including past dates and leap day', date => {
    const iso = parseDueDate({ date, time: '17:00' })!
    expect(iso).toMatch(/Z$/)
    expect(dueDatePickerValues(iso)).toEqual({ date, time: '17:00' })
    const [year, month, day] = date.split('-')
    expect(formatDueDate(iso)).toBe(`${day}/${month}/${year} 17:00`)
  })
  it('converts to the expected instant for UTC, Vietnam and US timezones', () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const expected: Record<string, string> = {
      UTC: '2026-12-30T17:00:00.000Z', 'Asia/Saigon': '2026-12-30T10:00:00.000Z',
      'Asia/Ho_Chi_Minh': '2026-12-30T10:00:00.000Z', 'America/New_York': '2026-12-30T22:00:00.000Z',
    }
    const iso = parseDueDate({ date: '2026-12-30', time: '17:00' })!
    if (expected[zone]) expect(iso).toBe(expected[zone])
    expect(dueDatePickerValues(iso)).toEqual({ date: '2026-12-30', time: '17:00' })
    if (zone === 'America/New_York') {
      expect(parseDueDate({ date: '2026-03-08', time: '02:30' })).toBeNull()
      expect(parseDueDate({ date: '2026-07-01', time: '17:00' })).toBe('2026-07-01T21:00:00.000Z')
    }
  })
  it('rejects invalid/non-zoned stored dates and never renders Invalid Date', () => {
    for (const value of [null, undefined, '', 'not a date', '30/12/2026', '2026-12-30T17:00:00', '2026-02-30T17:00:00Z']) {
      expect(dueTimestamp(value)).toBeNull()
      expect(formatDueDate(value)).toBeNull()
      expect(isOverdue(value, false, Date.now())).toBe(false)
    }
  })
  it('uses strictly after deadline and only the named Done column, never the last position', () => {
    const due = '2026-12-30T10:00:00.000Z'
    const time = Date.parse(due)
    expect(isOverdue(due, false, time - 1)).toBe(false)
    expect(isOverdue(due, false, time)).toBe(false)
    expect(isOverdue(due, false, time + 1)).toBe(true)
    expect(isOverdue(due, true, time + 1)).toBe(false)
    expect(isDoneList({ id: 'last', title: 'Đang thực hiện', cards: [] })).toBe(false)
    expect(isDoneList({ id: 'first', title: 'Done', cards: [] })).toBe(true)
  })
  it.each(['Done', 'Hoàn thành', ' done ', ' HOÀN THÀNH '])('recognizes completed List %s', title => {
    expect(isDoneList({ id: 'completed', title, cards: [] })).toBe(true)
  })
})
