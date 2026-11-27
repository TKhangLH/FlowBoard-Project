import { act, fireEvent, screen } from '@testing-library/react'
import { vi } from 'vitest'

/** Complete the title's single-click delay before starting DOM/API assertions. */
export async function openCardFromTitle(title: string) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    fireEvent.click(screen.getByText(title))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350)
    })
  } finally {
    vi.useRealTimers()
  }
}
