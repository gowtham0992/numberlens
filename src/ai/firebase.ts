import { initializeApp, type FirebaseApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai'
import { fetchAndActivate, getRemoteConfig, getValue, type RemoteConfig } from 'firebase/remote-config'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

/** False until .env.local is filled in. The app still works by hand without it. */
export const firebaseConfigured = Boolean(config.apiKey && config.projectId && config.appId)

/** Remote Config keys and their in-app defaults. Change them in the console, no redeploy. */
export const REMOTE_DEFAULTS = {
  cloud_model: 'gemini-3.5-flash-lite',
} as const

let app: FirebaseApp | undefined
let ai: AI | undefined
let remoteConfig: RemoteConfig | undefined

export function getFirebase(): { app: FirebaseApp; ai: AI } | null {
  if (!firebaseConfigured) return null
  if (!app) {
    app = initializeApp(config)

    // App Check is mandatory for Firebase AI Logic. In development, set
    // VITE_APPCHECK_DEBUG=true, copy the token Chrome prints to the console,
    // and register it in the Firebase console. Never commit a debug token.
    // VITE_APPCHECK_DEBUG_TOKEN (a UUID you registered) keeps the same token across
    // browsers; VITE_APPCHECK_DEBUG=true makes the SDK print a fresh one instead.
    const debug = import.meta.env.DEV && (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || import.meta.env.VITE_APPCHECK_DEBUG === 'true')
    if (debug) {
      ;(self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN =
        import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true
    }
    const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY
    if (siteKey || debug) {
      initializeAppCheck(app, {
        // In debug mode the provider is never asked for a token, so a placeholder key is fine.
        provider: new ReCaptchaEnterpriseProvider(siteKey || 'debug-mode-placeholder'),
        isTokenAutoRefreshEnabled: true,
      })
    }

    ai = getAI(app, { backend: new GoogleAIBackend() })

    remoteConfig = getRemoteConfig(app)
    remoteConfig.defaultConfig = { ...REMOTE_DEFAULTS }
    remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000
    // Fire and forget: defaults are used until the fetch lands.
    void fetchAndActivate(remoteConfig).catch(() => {})
  }
  return { app, ai: ai! }
}

export function remoteString(key: keyof typeof REMOTE_DEFAULTS): string {
  if (!remoteConfig) return REMOTE_DEFAULTS[key]
  return getValue(remoteConfig, key).asString() || REMOTE_DEFAULTS[key]
}
