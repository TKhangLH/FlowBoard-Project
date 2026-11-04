import { useEffect, useState } from 'react'
import { dueTimestamp, isOverdue } from './dueDate'

/** Exact deadline wake-up, bounded heartbeat for clock changes, and tab-return refresh. */
export function useDueDate(value: string | null | undefined, done: boolean) {
  const [now, setNow] = useState(Date.now)
  const timestamp = dueTimestamp(value)
  useEffect(() => {
    if (timestamp === null) return
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const current = Date.now()
      setNow(current)
      timer = setTimeout(refresh, current > timestamp ? 60_000 : Math.min(60_000, timestamp - current + 1))
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [timestamp])
  return isOverdue(value, done, now)
}
