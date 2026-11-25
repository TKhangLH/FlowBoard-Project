export function formatNotificationTime(isoDate: string): string {
  const timestamp = Date.parse(isoDate)
  if (Number.isNaN(timestamp)) return ''
  const now = Date.now()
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
    unit
  )
}
