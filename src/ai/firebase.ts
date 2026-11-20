import { initializeApp, type FirebaseApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check'
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai'
import { fetchAndActivate, getRemoteConfig, getValue, type RemoteConfig } from 'firebase/remote-config'
import { isNative, nativeConfig } from './native'

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

/** False until .env.local is filled in. The app still works by hand without it. */
export const firebaseConfigured = isNative() || Boolean(config.apiKey && config.projectId && config.appId)

/** Remote Config keys and their in-app defaults. Change them in the console, no redeploy. */
export const REMOTE_DEFAULTS = {
  /** the cloud model used for every cloud read */
  cloud_model: 'gemini-3.5-flash-lite',
  /** kill switch: 'false' turns the consented cloud photo route off without a redeploy */
  cloud_photo_enabled: 'true',
} as const

let app: FirebaseApp | undefined
let ai: AI | undefined
let remoteConfig: RemoteConfig | undefined
let remoteReady: Promise<void> = Promise.resolve()
/** On Android, Remote Config is fetched by the app in Kotlin and handed over here. */
let nativeValues: Record<string, string> = {}

/**
 * Called once at page load, not on the first click, so App Check has its
 * token and Remote Config has its values before the first read is asked for.
 */
export function getFirebase(): { app: FirebaseApp; ai: AI } | null {
  // Inside the Android app, Firebase (and App Check with Play Integrity) is started in Kotlin, not here.
  if (isNative()) {
    remoteReady = nativeConfig().then((v) => { nativeValues = v }, () => undefined)
    return null
  }
  if (!firebaseConfigured) return null
  if (!app) {
    app = initializeApp(config)

    // App Check is mandatory for Firebase AI Logic. For local development,
    // VITE_APPCHECK_DEBUG_TOKEN (a UUID registered in the console) or
    // VITE_APPCHECK_DEBUG=true goes in .env.development.local, which Vite only
    // loads for the dev server, so a debug token can never reach a production build.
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

    // Limited-use App Check tokens: each cloud request carries a token that is spent once, so a
    // captured request cannot be replayed against the project's quota (replay protection).
    ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true })

    remoteConfig = getRemoteConfig(app)
    remoteConfig.defaultConfig = { ...REMOTE_DEFAULTS }
    remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000
    // Wait for remote values, but never longer than 2 seconds: offline or slow,
    // the in-app defaults are used and the read still goes ahead.
    remoteReady = Promise.race([
      fetchAndActivate(remoteConfig).then(() => undefined, () => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ])
  }
  return { app, ai: ai! }
}

/** Resolves once Remote Config has been fetched, or has timed out. */
export function whenRemoteReady(): Promise<void> {
  return remoteReady
}

/** Always reads the current value, so a change that lands mid-session takes effect on the next read. */
export function remoteString(key: keyof typeof REMOTE_DEFAULTS): string {
  if (isNative()) return nativeValues[key] || REMOTE_DEFAULTS[key]
  if (!remoteConfig) return REMOTE_DEFAULTS[key]
  return getValue(remoteConfig, key).asString() || REMOTE_DEFAULTS[key]
}
