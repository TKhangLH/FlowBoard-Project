import type { FirebaseOptions } from 'firebase/app'

export const firebaseWebConfig: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const firebaseWebPushVapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY

export function isFirebaseWebPushConfigured(): boolean {
  return Boolean(
    firebaseWebConfig.apiKey &&
    firebaseWebConfig.authDomain &&
    firebaseWebConfig.projectId &&
    firebaseWebConfig.messagingSenderId &&
    firebaseWebConfig.appId &&
    firebaseWebPushVapidKey,
  )
}
