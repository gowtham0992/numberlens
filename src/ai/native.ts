/**
 * Bridge to the Android app.
 *
 * On Android the same screen runs inside the NumberLens app, and every model
 * call goes to Kotlin, where the Firebase AI Logic Android SDK runs it:
 * Gemini Nano on the phone through AICore, or Gemini in the cloud. The web
 * SDK is not used there at all.
 *
 * The routing table, the prompt, the checks on what comes back and all the
 * arithmetic stay in this shared TypeScript, so the phone and the browser
 * cannot drift apart. Kotlin is told which inference mode to use; it does
 * not decide.
 */

export type NativeMode = 'only_on_device' | 'prefer_on_device' | 'prefer_in_cloud' | 'only_in_cloud'
export type NativeStatus = 'unavailable' | 'downloadable' | 'downloading' | 'available'

/** What Kotlin sends back for one read. */
export interface NativeReply {
  ok: boolean
  text?: string
  /** which path actually served the answer */
  source?: 'device' | 'cloud'
  /** 'device_missing' when on-device was required and is not there; otherwise a short reason */
  error?: string
}

/** The object Kotlin injects with addJavascriptInterface. Every call returns at once; the answer comes through `settle`. */
interface AndroidHost {
  status(id: string): void
  download(id: string): void
  generate(id: string, requestJson: string): void
  config(id: string): void
  speak(id: string, text: string, rate: number): void
  openCamera(): void
  stopSpeaking(): void
  /** What the native screens need to draw themselves: sent whenever it changes. */
  state?(json: string): void
}

interface Pending {
  resolve: (value: unknown) => void
  progress?: (fraction: number) => void
  timer?: ReturnType<typeof setTimeout>
}

declare global {
  interface Window {
    NumberLensAndroid?: AndroidHost
    /** Kotlin calls these with evaluateJavascript. */
    __numberlens?: {
      settle(id: string, value: unknown): void
      progress(id: string, fraction: number): void
      /** a photo shared to the app from the gallery */
      sharedPhoto(base64: string, mimeType: string): void
      /** a photo handed over could not be opened */
      photoFailed(): void
      /** Android's Back button: true when the interface closed something itself */
      back(): boolean
      /** A tap on one of the app's native screens: "read this text", "open that bill", and so on. */
      command(name: string, arg?: string): void
    }
  }
}

const pending = new Map<string, Pending>()
let onShared: ((photo: Blob) => void) | null = null
let waitingShared: Blob | null = null

/** Register what to do with a photo shared to the app. A photo that arrived before this is delivered at once. */
export function onSharedPhoto(handler: (photo: Blob) => void): () => void {
  onShared = handler
  if (waitingShared) { const p = waitingShared; waitingShared = null; handler(p) }
  return () => { if (onShared === handler) onShared = null }
}
let nextId = 0

function host(): AndroidHost | undefined {
  return typeof window !== 'undefined' ? window.NumberLensAndroid : undefined
}

/** True when running inside the Android app. */
export function isNative(): boolean {
  return host() !== undefined
}

if (typeof window !== 'undefined') {
  window.__numberlens = {
    settle(id, value) {
      const p = pending.get(id)
      if (!p) return
      clearTimeout(p.timer)
      pending.delete(id)
      p.resolve(value)
    },
    back() {
      return onBack ? onBack() : false
    },
    photoFailed() {
      onPhotoFailed?.()
    },
    command(name, arg) {
      onCommand?.(name, arg ?? '')
    },
    progress(id, fraction) {
      pending.get(id)?.progress?.(fraction)
    },
    sharedPhoto(base64, mimeType) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const photo = new Blob([bytes], { type: mimeType })
      if (onShared) onShared(photo)
      else waitingShared = photo
    },
  }
}

/**
 * Call into Kotlin and wait for its answer. Every call has a time limit, so a
 * call Kotlin never answers fails cleanly instead of leaving the screen stuck.
 */
function call<T>(start: (h: AndroidHost, id: string) => void, options: { progress?: (fraction: number) => void; timeoutMs?: number; idleMs?: number } = {}): Promise<T> {
  const h = host()
  if (!h) return Promise.reject(new Error('Not running in the Android app'))
  const id = `nl${++nextId}`
  return new Promise<T>((resolve, reject) => {
    const limit = options.timeoutMs ?? options.idleMs
    const arm = () => (limit ? setTimeout(() => { pending.delete(id); reject(new Error('The phone did not answer in time')) }, limit) : undefined)
    const entry: Pending = { resolve: resolve as (value: unknown) => void, timer: arm() }
    // With idleMs, the clock restarts each time progress is reported: a long download is fine, a stalled one is not.
    entry.progress = (fraction) => {
      if (options.idleMs) { clearTimeout(entry.timer); entry.timer = arm() }
      options.progress?.(fraction)
    }
    pending.set(id, entry)
    start(h, id)
  })
}

let onBack: (() => boolean) | null = null
let onCommand: ((name: string, arg: string) => void) | null = null

/** The Android app's own screens (home, saved bills, the top bar) act on the shared code through these commands. */
export function onNativeCommand(handler: (name: string, arg: string) => void): () => void {
  onCommand = handler
  return () => { if (onCommand === handler) onCommand = null }
}

/** Tell the Android app what to draw on its own screens. A no-op in a browser. */
export function nativeState(state: object): void {
  host()?.state?.(JSON.stringify(state))
}
let onPhotoFailed: (() => void) | null = null

/** What to do when a photo from the native camera or picker could not be opened. */
export function onNativePhotoFailed(handler: () => void): () => void {
  onPhotoFailed = handler
  return () => { if (onPhotoFailed === handler) onPhotoFailed = null }
}

/** Open the Android app's own camera screen. The photo comes back through onSharedPhoto. */
export function nativeOpenCamera(): void {
  host()?.openCamera()
}

/** Register what Android's Back button should close. Return true when something was closed. */
export function onBackButton(handler: () => boolean): () => void {
  onBack = handler
  return () => { if (onBack === handler) onBack = null }
}

/** Remote Config values as the Android app sees them (the same keys as on the web). */
export function nativeConfig(): Promise<Record<string, string>> {
  return call<Record<string, string>>((h, id) => h.config(id), { timeoutMs: 5000 })
}

/** Say something with Android's own voice. Resolves when it has been said, or could not be. */
export function nativeSpeak(text: string, rate = 1): Promise<void> {
  return call<{ ok: boolean }>((h, id) => h.speak(id, text, rate), { timeoutMs: 20_000 }).then(() => undefined, () => undefined)
}

export function nativeStopSpeaking(): void {
  host()?.stopSpeaking()
}

/** The on-device model's name as the phone reports it (for example nano-v4-full), once known. */
export let nativeModelName: string | null = null

export function nativeStatus(): Promise<NativeStatus> {
  return call<{ status: NativeStatus; model?: string | null }>((h, id) => h.status(id), { timeoutMs: 10_000 }).then((r) => {
    nativeModelName = r.model ?? nativeModelName
    return r.status
  })
}

export function nativeDownload(onProgress: (fraction: number) => void): Promise<void> {
  // A model download can take many minutes, so there is no overall limit. But if nothing at all is
  // heard for five minutes, it is treated as stalled.
  return call<{ ok: boolean; error?: string }>((h, id) => h.download(id), { progress: onProgress, idleMs: 5 * 60_000 }).then((r) => {
    if (!r.ok) throw new Error(r.error ?? 'download failed')
  })
}

export function nativeGenerate(mode: NativeMode, cloudModel: string, prompt: string, imageBase64?: string): Promise<NativeReply> {
  return call<NativeReply>((h, id) => h.generate(id, JSON.stringify({ mode, cloudModel, prompt, imageBase64: imageBase64 ?? null })), { timeoutMs: 90_000 })
}
