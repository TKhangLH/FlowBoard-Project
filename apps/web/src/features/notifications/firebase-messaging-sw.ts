/// <reference lib="webworker" />
import { firebaseWebConfig } from './firebaseConfig'

const serviceWorker = self as unknown as ServiceWorkerGlobalScope

function safeTargetPath(value: unknown): string {
  if (typeof value !== 'string') return '/notifications'
  try {
    const target = new URL(value, self.location.origin)
    return target.origin === self.location.origin
      ? `${target.pathname}${target.search}${target.hash}`
      : '/notifications'
  } catch {
    return '/notifications'
  }
}

// Register before Firebase Messaging so the default notification click handler is not replaced.
serviceWorker.addEventListener('notificationclick', (event) => {
  const path = safeTargetPath(event.notification.data?.url)
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await serviceWorker.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const current = windows.find((client) => new URL(client.url).origin === self.location.origin)
    if (current) {
      await current.focus()
      await current.navigate(new URL(path, self.location.origin).href)
    } else {
      await serviceWorker.clients.openWindow(new URL(path, self.location.origin).href)
    }
  })())
})

const [{ initializeApp }, { getMessaging, onBackgroundMessage }] = await Promise.all([
  import('firebase/app'),
  import('firebase/messaging/sw'),
])
const firebaseApp = initializeApp(firebaseWebConfig, 'flowboard-web-push')
const messaging = getMessaging(firebaseApp)

onBackgroundMessage(messaging, (payload) => {
  const data = payload.data ?? {}
  void serviceWorker.registration.showNotification(data.title || 'FlowBoard', {
    body: data.body || 'Bạn có thông báo mới.',
    icon: '/favicon.svg',
    data: { url: safeTargetPath(data.url) },
  })
})
