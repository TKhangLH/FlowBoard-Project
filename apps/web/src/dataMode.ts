export function isMockMode(): boolean {
  if (import.meta.env.MODE === 'test') return true

  return (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('data') === 'mock'
  )
}
