import { useCallback, useEffect, useState } from 'react'
import { getApps, initializeApp } from 'firebase/app'
import {
  getMessaging,
  isSupported,
  onRegistered,
  onUnregistered,
  register as registerForPush,
  unregister as unregisterFromPush,
} from 'firebase/messaging'
import firebaseMessagingWorkerUrl from '../firebase-messaging-sw.ts?worker&url'
import { pushInstallationApi } from '../api/pushInstallationApi'
import { firebaseWebConfig, firebaseWebPushVapidKey, isFirebaseWebPushConfigured } from '../firebaseConfig'
import { useAuthStore } from '../../auth/stores/useAuthStore'

const FID_STORAGE_KEY = 'flowboard-firebase-push-fid'
const ENABLED_STORAGE_KEY = 'flowboard-firebase-push-enabled'

function getFirebaseMessaging() {
  const app = getApps().find((item) => item.name === 'flowboard-web-push')
    ?? initializeApp(firebaseWebConfig, 'flowboard-web-push')
  return getMessaging(app)
}

export function usePushNotifications() {
  const [supported, setSupported] = useState(false)
  const [enabled, setEnabled] = useState(() => localStorage.getItem(ENABLED_STORAGE_KEY) === 'true')
  const [isWorking, setIsWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const configured = isFirebaseWebPushConfigured()

  useEffect(() => {
    let active = true
    let unsubscribeRegistered: (() => void) | undefined
    let unsubscribeUnregistered: (() => void) | undefined
    void isSupported().then((result) => {
      if (!active) return
      setSupported(result)
      if (!result || !configured) return

      const messaging = getFirebaseMessaging()
      unsubscribeRegistered = onRegistered(messaging, (fid) => {
        if (localStorage.getItem(ENABLED_STORAGE_KEY) !== 'true') return
        void pushInstallationApi.register(fid).then(() => {
          localStorage.setItem(FID_STORAGE_KEY, fid)
        }).catch(() => {})
      })
      unsubscribeUnregistered = onUnregistered(messaging, (fid) => {
        void pushInstallationApi.remove(fid).catch(() => {})
        if (localStorage.getItem(FID_STORAGE_KEY) === fid) {
          localStorage.removeItem(FID_STORAGE_KEY)
          localStorage.removeItem(ENABLED_STORAGE_KEY)
          setEnabled(false)
        }
      })

      if (Notification.permission === 'granted' && localStorage.getItem(ENABLED_STORAGE_KEY) === 'true') {
        void navigator.serviceWorker.register(firebaseMessagingWorkerUrl, { type: 'module' }).then((registration) =>
          registerForPush(messaging, {
            vapidKey: firebaseWebPushVapidKey,
            serviceWorkerRegistration: registration,
          })
        ).catch(() => {})
      }
    }).catch(() => {
      if (active) setSupported(false)
    })
    return () => {
      active = false
      unsubscribeRegistered?.()
      unsubscribeUnregistered?.()
    }
  }, [configured])

  const enable = useCallback(async () => {
    setIsWorking(true)
    setError(null)
    try {
      if (!configured) throw new Error('Firebase chưa được cấu hình cho ứng dụng web.')
      if (!supported) throw new Error('Trình duyệt này chưa hỗ trợ thông báo đẩy.')
      if (!firebaseWebPushVapidKey) throw new Error('Thiếu khóa Web Push của Firebase.')
      if (!useAuthStore.getState().isAuthenticated) throw new Error('Vui lòng đăng nhập trước khi bật thông báo.')

      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Bạn chưa cấp quyền gửi thông báo cho trình duyệt.')

      const registration = await navigator.serviceWorker.register(firebaseMessagingWorkerUrl, { type: 'module' })
      const messaging = getFirebaseMessaging()
      const fidPromise = new Promise<string>((resolve, reject) => {
        let unsubscribe: (() => void) | undefined
        const timeout = window.setTimeout(() => {
          unsubscribe?.()
          reject(new Error('Firebase chưa trả về Installation ID. Hãy thử bật lại.'))
        }, 15000)

        unsubscribe = onRegistered(messaging, (fid) => {
          window.clearTimeout(timeout)
          unsubscribe?.()
          void pushInstallationApi.register(fid).then(() => {
            localStorage.setItem(FID_STORAGE_KEY, fid)
            localStorage.setItem(ENABLED_STORAGE_KEY, 'true')
            resolve(fid)
          }).catch(async (registrationError: unknown) => {
            await pushInstallationApi.remove(fid).catch(() => {})
            reject(registrationError)
          })
        })

        void registerForPush(messaging, {
          vapidKey: firebaseWebPushVapidKey,
          serviceWorkerRegistration: registration,
        }).catch((registrationError: unknown) => {
          window.clearTimeout(timeout)
          unsubscribe?.()
          reject(registrationError)
        })
      })

      await fidPromise
      setEnabled(true)
    } catch (cause) {
      if (supported && configured) {
        await unregisterFromPush(getFirebaseMessaging()).catch(() => {})
      }
      setError(cause instanceof Error ? cause.message : 'Không thể bật thông báo đẩy. Hãy thử lại.')
    } finally {
      setIsWorking(false)
    }
  }, [configured, supported])

  const disable = useCallback(async () => {
    setIsWorking(true)
    setError(null)
    try {
      const fid = localStorage.getItem(FID_STORAGE_KEY)
      if (fid) await pushInstallationApi.remove(fid)
      if (supported && configured) await unregisterFromPush(getFirebaseMessaging())
      localStorage.removeItem(FID_STORAGE_KEY)
      localStorage.removeItem(ENABLED_STORAGE_KEY)
      setEnabled(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tắt thông báo đẩy. Hãy thử lại.')
    } finally {
      setIsWorking(false)
    }
  }, [configured, supported])

  return { configured, supported, enabled, isWorking, error, enable, disable }
}
