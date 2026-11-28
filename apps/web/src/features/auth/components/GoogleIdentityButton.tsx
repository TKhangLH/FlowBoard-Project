import { useEffect, useRef, useState, type ReactNode } from 'react'
import { apiRequest } from '../../../api'
import { isMockMode } from '../../../dataMode'

interface GoogleIdentityApi {
  initialize(config: { client_id: string; callback: (response: { credential?: string }) => void }): void
  renderButton(parent: HTMLElement, options: { text: 'continue_with'; width: number; locale: string }): void
}

function googleIdentityApi() {
  return (window as Window & { google?: { accounts?: { id?: GoogleIdentityApi } } }).google?.accounts?.id
}

let scriptRequest: Promise<GoogleIdentityApi> | undefined

function loadGoogleIdentityApi(): Promise<GoogleIdentityApi> {
  const existing = googleIdentityApi()
  if (existing) return Promise.resolve(existing)
  scriptRequest ??= new Promise<GoogleIdentityApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    const unavailable = () => {
      script.remove()
      reject(new Error('Google Identity Services unavailable'))
    }
    script.onload = () => {
      const api = googleIdentityApi()
      if (api) resolve(api)
      else unavailable()
    }
    script.onerror = unavailable
    document.head.appendChild(script)
  }).catch(error => {
    scriptRequest = undefined
    throw error
  })
  return scriptRequest
}

interface GoogleIdentityButtonProps {
  onCredential: (credential: string) => void
  disabled?: boolean
  unavailable?: ReactNode
  heading?: string
}

export function GoogleIdentityButton({ onCredential, disabled, unavailable, heading }: GoogleIdentityButtonProps) {
  const [status, setStatus] = useState<'loading' | 'disabled' | 'ready' | 'error'>('loading')
  const mockMode = isMockMode()
  const containerRef = useRef<HTMLDivElement>(null)
  const credentialHandler = useRef(onCredential)

  useEffect(() => { credentialHandler.current = onCredential }, [onCredential])

  useEffect(() => {
    if (mockMode) return

    const controller = new AbortController()
    const container = containerRef.current
    async function setup() {
      const { data } = await apiRequest<{ data: { clientId: string | null } }>('/api/auth/google/config',
        { signal: controller.signal }, { refreshOnUnauthorized: false })
      if (controller.signal.aborted || !container) return
      if (!data.clientId) {
        setStatus('disabled')
        return
      }
      const google = await loadGoogleIdentityApi()
      if (controller.signal.aborted) return
      google.initialize({
        client_id: data.clientId,
        callback: ({ credential }) => {
          if (!controller.signal.aborted && credential) credentialHandler.current(credential)
        },
      })
      google.renderButton(container, { text: 'continue_with', width: 240, locale: 'vi' })
      setStatus('ready')
    }
    void setup().catch(() => {
      if (!controller.signal.aborted) setStatus('error')
    })
    return () => {
      controller.abort()
      container?.replaceChildren()
    }
  }, [mockMode])

  if (mockMode) return unavailable ?? null

  return (
    <>
      {status === 'ready' && heading && <h2 className="mb-2 text-sm font-medium">{heading}</h2>}
      <div hidden={status !== 'ready'} inert={disabled}>
        <div ref={containerRef} className="flex justify-center" />
      </div>
      {status === 'disabled' && unavailable}
      {status === 'error' && unavailable && (
        <p role="status" className="text-center text-sm" style={{ color: 'var(--clr-text-muted)' }}>
          Tạm thời không thể tải đăng nhập Google. Hãy thử tải lại trang.
        </p>
      )}
    </>
  )
}
