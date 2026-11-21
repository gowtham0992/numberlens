import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { firebaseConfigured, getFirebase, remoteString } from './ai/firebase'
import {
  DeviceModelMissing, deviceModelStatus, downloadDeviceModel, preparePhoto, ReadProblem, type DeviceStatus, type Source,
} from './ai/models'
import { NeedsConsent, readPhoto, readPhotoInCloud, readText, today, type ReadResult } from './ai/read'
import { isNative, nativeOpenCamera, nativeSpeak, nativeState, nativeStopSpeaking, onBackButton, onNativeCommand, onNativePhotoFailed, onSharedPhoto } from './ai/native'
import { NO_MODEL_JOBS, ROUTES } from './ai/routes'
import { Editor } from './components/Editor'
import { Picture, Yardstick } from './components/Pictures'
import { formatMoney, parseMoney, type Anchor, type Ymd } from './engine/engine'
import { addBill, daysLeft, loadBills, removeBill, sameBill, sortBills, whenWords, type SavedBill } from './lib/bills'
import {
  applyReading, applySharing, applyTypedDate, emptyDraft, EXAMPLES, loadAnchors, saveAnchors, tell, type Draft, type Kind,
} from './lib/draft'

// Bills come first: private paperwork read at a computer is where on-device reading runs today.
const KINDS: { id: Kind; label: string }[] = [
  { id: 'bill', label: 'A bill to pay' },
  { id: 'total', label: 'Do I have enough' },
  { id: 'discount', label: 'Sale price' },
  { id: 'compare', label: 'Which is cheaper' },
  { id: 'time', label: 'How long until' },
]

type ReadState =
  | { s: 'idle' }
  | { s: 'reading'; what: string }
  | { s: 'consent'; photo: Blob }
  | { s: 'failed'; message: string }

const NOTHING_SENT = 'Nothing was sent anywhere.'

/** The free tier allows a limited number of cloud reads a minute. Say so plainly instead of a vague failure. */
const busy429 = (e: unknown) => /\b429\b|quota|rate.?limit|high demand/i.test(String((e as Error)?.message ?? e))
const BUSY = 'The cloud reader is busy right now. Wait a minute and try again, or type the numbers in.'

export default function App() {
  const [kind, setKind] = useState<Kind>('bill')
  const [draft, setDraft] = useState<Draft>(() => emptyDraft())
  /** false until the person has shown, typed or chosen anything: until then the screen asks to be shown something */
  const [started, setStarted] = useState(false)
  const [bills, setBills] = useState<SavedBill[]>(loadBills)
  const [anchors, setAnchors] = useState<Anchor[]>(() => loadAnchors('USD'))
  const [anchorText, setAnchorText] = useState<Record<string, string>>({})
  const [read, setRead] = useState<ReadState>({ s: 'idle' })
  const [readSource, setReadSource] = useState<Source | 'hand'>('hand')
  const [unsure, setUnsure] = useState<Set<string>>(new Set())
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)
  const [photoBig, setPhotoBig] = useState(false)
  const [device, setDevice] = useState<DeviceStatus>('unavailable')
  const [keepOnDevice, setKeepOnDevice] = useState(false)
  const [download, setDownload] = useState<number | null>(null)
  const [downloadError, setDownloadError] = useState(false)
  const [typed, setPasted] = useState('')
  const [addToBasket, setAddToBasket] = useState(false)
  const [checkOpen, setCheckOpen] = useState(false)
  const [dialog, setDialog] = useState<'how' | 'yard' | 'camera' | null>(null)
  /** bumped when a new answer arrives (a read, an example, a new question), so its picture builds once; typing does not replay it */
  const [buildKey, setBuildKey] = useState(0)
  /** size of the last photo that left the device, for the privacy meter */
  const [sentBytes, setSentBytes] = useState<number | null>(null)
  const [counting, setCounting] = useState(false)
  const countRun = useRef(0)
  /** settles once the device's ability to read by itself is known */
  const [statusKnown] = useState(deferred)
  const lastPhotoBytes = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLElement>(null)

  // Start Firebase at page load so App Check and Remote Config are ready before the first read.
  useEffect(() => {
    getFirebase()
    void deviceModelStatus().then((status) => {
      setDevice(status)
      // Private by default wherever the device can actually do the reading itself.
      setKeepOnDevice(status === 'available')
      statusKnown.resolve()
    })
  }, [statusKnown])

  const deviceReady = device === 'available'
  const outcome = useMemo(() => tell(kind, draft, anchors, today()), [kind, draft, anchors])
  const told = outcome.told
  // What is read aloud and given to screen readers. The cash to hand over is part of the answer, so it is said too.
  const cashWords = (() => {
    const a = told?.answer
    if (a?.kind !== 'total' || !a.cash) return ''
    // At most ten pieces are said, like the ten that are drawn: nobody should hear "$100" a thousand times.
    const list = (pieces: { value: number }[]) => {
      const said = pieces.slice(0, 10).map((p) => formatMoney(p.value, draft.currency)).join(', ')
      return pieces.length > 10 ? `${said} and ${pieces.length - 10} more` : said
    }
    const back = !a.cash.back.length ? 'That is the exact amount.'
      : `You should get back about ${formatMoney(a.cash.backTotal, draft.currency)}${a.cash.back.length <= 6 ? `: ${list(a.cash.back)}` : ''}.`
    return `One way to pay in cash: hand over ${list(a.cash.give)}. ${back}`
  })()
  const spoken = told ? [told.headline, told.detail, ...told.notes.map((n) => n.text), cashWords].filter(Boolean).join(' ') : ''

  /** Which flagged fields the person has now changed by hand: those no longer need the "please check" mark. */
  function touched(prev: Draft, next: Draft): string[] {
    const keys: [string, (d: Draft) => unknown][] = [
      ['discount.price', (d) => d.discount.price], ['discount.percentOff', (d) => d.discount.percentOff], ['discount.now', (d) => d.discount.now],
      ['compare.a.quantity', (d) => d.compare.a.quantity], ['compare.a.unit', (d) => d.compare.a.unit],
      ['compare.b.quantity', (d) => d.compare.b.quantity], ['compare.b.unit', (d) => d.compare.b.unit],
      ['total.items', (d) => JSON.stringify(d.total.items.map((i) => [i.label, i.amount]))],
      ['time.target', (d) => d.time.target], ['time.now', (d) => d.time.now],
      ['bill.amount', (d) => d.bill.amount], ['bill.due', (d) => d.bill.due],
    ]
    return keys.filter(([, get]) => get(prev) !== get(next)).map(([k]) => k)
  }

  function edit(next: Draft) {
    setStarted(true)
    const done = touched(draft, next)
    if (done.some((k) => unsure.has(k))) setUnsure(new Set([...unsure].filter((k) => !done.includes(k))))
    // Yardsticks belong to a currency: 15 means something different in dollars and in yen.
    if (next.currency !== draft.currency) { setAnchors(loadAnchors(next.currency)); setAnchorText({}) }
    setDraft(next)
    setReadSource('hand')
  }

  function clearPhoto() {
    if (photoUrl) URL.revokeObjectURL(photoUrl)
    setPhotoUrl(null)
    setPhotoBig(false)
  }

  function finishRead(result: ReadResult, from: 'photo' | 'text', typed = '') {
    // A typed sentence with no numbers in it leaves the opening screen where it is, with the message on it.
    if (result.reading || from === 'photo') setStarted(true)
    if (!result.reading) {
      setRead({
        s: 'failed',
        message: from === 'photo'
          ? 'I could not find numbers I trust in that photo. Try a closer, sharper one, or type the numbers in.'
          : 'I could not find numbers I trust in that text. Try saying it more simply, or type the numbers in.',
      })
      return
    }
    const r = result.reading
    const adding = addToBasket && kind === 'total' && r.kind === 'total'
    let next = applyReading(draft, r, adding)
    // "for 4 of us", "plus a 15% tip": how a typed bill is shared is picked out by plain code, not the model.
    if (r.kind === 'total' && typed) next = applySharing(next, typed)
    // A date written in a typed sentence is taken from the sentence by plain code, not from the model.
    const dated = r.kind === 'bill' && typed ? applyTypedDate(next, typed, today()) : null
    if (dated?.set) next = dated.draft
    if (next.currency !== draft.currency) { setAnchors(loadAnchors(next.currency)); setAnchorText({}) }
    setDraft(next)
    setKind(r.kind)
    setUnsure(new Set(dated?.set ? r.unsure.filter((k) => k !== 'bill.due') : r.unsure))
    setReadSource(result.source)
    setSentBytes(result.source === 'cloud' && from === 'photo' ? lastPhotoBytes.current : null)
    setBuildKey((k) => k + 1)
    setRead({ s: 'idle' })
    // Anything the reader was unsure of needs the person's eyes: open the check panel for them.
    setCheckOpen(r.unsure.length > 0)
    requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  // Each read, example or opened bill takes a number. An answer that comes back for an older number is
  // dropped: a slow read must never put its figures under a newer photo.
  const readSeq = useRef(0)

  async function onPhoto(file: Blob) {
    const seq = ++readSeq.current
    clearPhoto()
    setUnsure(new Set())
    let photo: Blob
    try {
      photo = await preparePhoto(file)
    } catch {
      if (seq === readSeq.current) setRead({ s: 'failed', message: 'That file could not be opened as a photo. Try a different one.' })
      return
    }
    if (seq !== readSeq.current) return
    setPhotoUrl(URL.createObjectURL(photo))
    setStarted(true)
    // A new photo starts from nothing: the last answer must not sit above a photo it did not come from,
    // while this one is being read or if nothing can be read from it. (Adding to a basket keeps the basket.)
    if (!(addToBasket && kind === 'total')) setDraft(emptyDraft(draft.currency))
    lastPhotoBytes.current = photo.size
    setRead({ s: 'reading', what: keepOnDevice ? 'Reading the photo on this device' : 'Reading the photo' })
    try {
      const result = await readPhoto(photo, { keepOnDevice, deviceReady })
      if (seq === readSeq.current) finishRead(result, 'photo')
    } catch (e) {
      if (seq !== readSeq.current) return
      if (e instanceof NeedsConsent) {
        if (remoteString('cloud_photo_enabled') === 'false') setRead({ s: 'failed', message: 'This device cannot read photos by itself, and cloud reading is switched off right now. You can type the numbers in.' })
        else setRead({ s: 'consent', photo })
      } else if (e instanceof ReadProblem) {
        setRead({ s: 'failed', message: e.message })
      } else if (keepOnDevice) {
        setRead({ s: 'failed', message: `The photo could not be read on this device${e instanceof DeviceModelMissing ? '' : ' this time'}. ${NOTHING_SENT} You can try again or type the numbers in.` })
      } else {
        setRead({ s: 'failed', message: busy429(e) ? BUSY : 'Reading the photo did not work this time. You can try again or type the numbers in.' })
      }
    }
  }

  async function onConsent(photo: Blob) {
    const seq = ++readSeq.current
    setRead({ s: 'reading', what: 'Reading the photo in the cloud' })
    try {
      const result = await readPhotoInCloud(photo)
      if (seq === readSeq.current) finishRead(result, 'photo')
    } catch (e) {
      if (seq !== readSeq.current) return
      setRead({ s: 'failed', message: busy429(e) ? BUSY : 'The cloud could not be reached. Check your connection, or type the numbers in.' })
    }
  }

  async function onPaste(given?: string) {
    const pasted = given ?? typed
    if (!pasted.trim()) return
    const seq = ++readSeq.current
    clearPhoto()
    setUnsure(new Set())
    setRead({ s: 'reading', what: keepOnDevice ? 'Reading your text on this device' : 'Reading your text' })
    try {
      const result = await readText(pasted, { keepOnDevice, deviceReady })
      if (seq === readSeq.current) finishRead(result, 'text', pasted)
    } catch (e) {
      if (seq !== readSeq.current) return
      setRead({
        s: 'failed',
        message: e instanceof ReadProblem ? e.message : keepOnDevice
          ? `The text could not be read on this device${e instanceof DeviceModelMissing ? '' : ' this time'}. ${NOTHING_SENT} You can try again or type the numbers in.`
          : busy429(e) ? BUSY : 'Reading the text did not work this time. Check your connection, or type the numbers in.',
      })
    }
  }

  async function onDownload() {
    setDownload(0)
    setDownloadError(false)
    try {
      await downloadDeviceModel(setDownload)
    } catch {
      setDownloadError(true)
    } finally {
      setDownload(null)
      const status = await deviceModelStatus()
      setDevice(status)
      if (status === 'available') setKeepOnDevice(true)
    }
  }

  /** Say something aloud and wait until it has been said. Android's own voice inside the app, the browser's elsewhere. */
  function say(textToSay: string, rate = 1): Promise<void> {
    if (isNative()) return nativeSpeak(textToSay, rate)
    if (!('speechSynthesis' in window)) return Promise.resolve()
    return new Promise<void>((done) => {
      const u = new SpeechSynthesisUtterance(textToSay)
      u.rate = rate
      u.onend = () => done()
      u.onerror = () => done()
      setTimeout(done, 6000)
      window.speechSynthesis.speak(u)
    })
  }

  function hush() {
    if (isNative()) nativeStopSpeaking()
    else if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }

  function speak() {
    stopCounting()
    if (spoken) void say(spoken)
  }

  /** The Android app has its own camera screen; everywhere else the viewfinder is a dialog. */
  function openCamera() {
    if (isNative()) nativeOpenCamera()
    else setDialog('camera')
  }

  function pickKind(next: Kind) {
    setStarted(true)
    stopCounting()
    setKind(next)
    setUnsure(new Set())
    setBuildKey((k) => k + 1)
  }

  /** Start from one of the examples, from the opening screen. */
  function startWith(next: Kind) {
    readSeq.current++
    setRead({ s: 'idle' })
    stopCounting()
    clearPhoto()
    setUnsure(new Set())
    setKind(next)
    edit(EXAMPLES.find((x) => x.kind === next)!.fill({ ...draft, currency: 'USD' }))
    setBuildKey((k) => k + 1)
  }

  const today0 = today()
  const thisBill = { label: draft.bill.label, amount: draft.bill.amount, currency: draft.currency, due: draft.bill.due, usual: draft.bill.usual }
  const billSaved = bills.some((b) => sameBill(b, thisBill))

  function openBill(b: SavedBill) {
    readSeq.current++
    setRead({ s: 'idle' })
    stopCounting()
    clearPhoto()
    setUnsure(new Set())
    setKind('bill')
    edit({ ...draft, currency: b.currency, bill: { label: b.label, amount: b.amount, due: b.due, usual: b.usual, minimum: '' } })
    setBuildKey((k) => k + 1)
    stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function fillExample() {
    stopCounting()
    clearPhoto()
    setUnsure(new Set())
    // The examples are written in dollars, whatever currency was read last.
    edit(example.fill({ ...draft, currency: 'USD' }))
    setBuildKey((k) => k + 1)
  }

  function toggleItem(index: number) {
    const items = draft.total.items.map((it, i) => (i === index ? { ...it, off: !it.off } : it))
    edit({ ...draft, total: { ...draft.total, items } })
  }

  function stopCounting() {
    countRun.current++
    setCounting(false)
    hush()
    stageRef.current?.querySelectorAll('.beat-on').forEach((el) => el.classList.remove('beat-on'))
  }

  /**
   * "Count with me": step through the picture one piece at a time, ringing each
   * piece and saying it aloud. The digits on screen never move or change; only a
   * ring travels. Pressing the button again stops it.
   */
  async function countWithMe() {
    if (counting) { stopCounting(); return }
    const beats = [...(stageRef.current?.querySelectorAll<HTMLElement>('[data-say]') ?? [])].slice(0, 40)
    // Some answers have nothing to count (a bill due today, a long wait). Say the answer instead, and show that it is being said.
    if (beats.length === 0) {
      const run = ++countRun.current
      setCounting(true)
      hush()
      await say(spoken)
      if (countRun.current === run) setCounting(false)
      return
    }
    const run = ++countRun.current
    setCounting(true)
    hush()
    for (const el of beats) {
      if (countRun.current !== run) return
      el.classList.add('beat-on')
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      // Each beat lasts at least 650 ms, and waits for the spoken word to finish.
      await Promise.all([new Promise<void>((r) => setTimeout(r, 650)), say(el.dataset.say!, 0.9)])
      el.classList.remove('beat-on')
    }
    if (countRun.current === run) setCounting(false)
  }

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = KINDS.findIndex((k) => k.id === kind)
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % KINDS.length
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + KINDS.length) % KINDS.length
          : e.key === 'Home' ? 0 : e.key === 'End' ? KINDS.length - 1 : -1
    if (next === -1) return
    e.preventDefault()
    pickKind(KINDS[next].id)
    document.getElementById(`tab-${KINDS[next].id}`)?.focus()
  }

  function setAnchorAmount(i: number, textValue: string) {
    // A yardstick cannot be negative: the minus sign is simply not accepted.
    if (textValue.includes('-')) return
    const id = anchors[i].id
    setAnchorText((t) => ({ ...t, [id]: textValue }))
    const cents = textValue.trim() === '' ? 0 : parseMoney(textValue)
    if (cents === null || cents < 0) return
    const next = anchors.map((x, j) => (j === i ? { ...x, amount: cents } : x))
    setAnchors(next)
    saveAnchors(draft.currency, next)
  }

  // A photo shared to the Android app from the gallery is read as if it had just been taken.
  const photoHandler = useRef(onPhoto)
  useEffect(() => { photoHandler.current = onPhoto })
  useEffect(() => onSharedPhoto((photo) => {
    // A photo can arrive the moment the app opens. Wait until the app knows whether this device can
    // read by itself; otherwise a private photo would be offered to the cloud by mistake.
    void statusKnown.promise.then(() => new Promise((r) => setTimeout(r, 60))).then(() => photoHandler.current(photo)).catch((e) => console.error('shared photo failed', e))
  }), [statusKnown])

  // The Android app draws its own home screen, saved-bills list and top bar. Their taps arrive here as
  // commands, and what they need to show is sent back whenever it changes. The sums and the pictures stay shared.
  const commandHandler = useRef<(name: string, arg: string) => void>(() => undefined)
  useEffect(() => {
    commandHandler.current = (name, arg) => {
      if (name === 'example') startWith(arg as Kind)
      else if (name === 'readText') { setPasted(arg); void onPaste(arg) }
      else if (name === 'openBill') { const b = bills.find((x) => x.id === arg); if (b) openBill(b) }
      else if (name === 'paidBill') setBills(removeBill(bills, arg))
      else if (name === 'keepOnDevice') setKeepOnDevice(arg === 'true')
      else if (name === 'download') void onDownload()
      else if (name === 'how') setDialog('how')
    }
  })
  useEffect(() => onNativeCommand((name, arg) => commandHandler.current(name, arg)), [])
  const overlay = dialog !== null || read.s === 'consent' || photoBig
  const nativeView = useMemo(() => !isNative() ? '' : JSON.stringify({
    started, keepOnDevice: keepOnDevice && device === 'available', deviceReady: device === 'available', device, download, downloadError,
    configured: firebaseConfigured, overlay,
    reading: read.s === 'reading' ? read.what : null,
    failed: read.s === 'failed' ? read.message : null,
    examples: EXAMPLES.map((x) => ({ kind: x.kind, title: x.title, hint: x.hint })),
    bills: sortBills(bills, today()).map((b) => {
      const days = daysLeft(b, today())
      return { id: b.id, label: b.label || 'Bill', amount: formatMoney(parseMoney(b.amount) ?? 0, b.currency), when: whenWords(days), days }
    }),
  }), [started, keepOnDevice, device, download, downloadError, overlay, read, bills])
  useEffect(() => { if (nativeView) nativeState(JSON.parse(nativeView)) }, [nativeView])

  useEffect(() => onNativePhotoFailed(() => setRead({ s: 'failed', message: 'That photo could not be opened. Try taking it again.' })), [])

  // Android's Back button closes whatever is open here first. Kotlin leaves the app only when this returns false.
  const backHandler = useRef<() => boolean>(() => false)
  useEffect(() => {
    backHandler.current = () => {
      if (dialog) { setDialog(null); return true }
      if (read.s === 'consent') { setRead({ s: 'idle' }); return true }
      if (counting) { stopCounting(); return true }
      if (photoBig) { setPhotoBig(false); return true }
      return false
    }
  })
  useEffect(() => onBackButton(() => backHandler.current()), [])

  const busy = read.s === 'reading'
  const canRead = firebaseConfigured && !busy
  const example = EXAMPLES.find((x) => x.kind === kind)!
  // On a narrow screen the boxes fold away, but never while there is nothing to show: then they are the next step.
  // While there is no answer, or a number is flagged, the boxes are the next step and cannot be folded away.
  const mustCheck = (!told && started) || unsure.size > 0
  const checkShown = checkOpen || mustCheck
  const checkTitle = photoUrl ? 'Check the numbers against your photo' : 'Check or change the numbers'

  return (
    <div className={`app${isNative() ? ' app-native' : ''}`}>
      <header className="bar">
        <a className="mark" href="/" aria-label="NumberLens home">
          {/* The mark: a lens with four tiles you can count, one of them in the app's blue. */}
          <svg viewBox="0 0 64 64" aria-hidden="true" className="mark-logo">
            <circle cx="28" cy="28" r="18" className="mark-ring" />
            <path d="M42.5 42.5L55.5 55.5" className="mark-handle" />
            <rect x="19" y="19" width="8" height="8" rx="2" className="mark-tile" />
            <rect x="29" y="19" width="8" height="8" rx="2" className="mark-tile mark-tile-go" />
            <rect x="19" y="29" width="8" height="8" rx="2" className="mark-tile" />
            <rect x="29" y="29" width="8" height="8" rx="2" className="mark-tile" />
          </svg>
          <span className="mark-name">NumberLens</span>
        </a>
        <div className="bar-end">
          <label className={`lock${deviceReady ? '' : ' lock-off'}`} title={deviceReady ? undefined : 'This device cannot read by itself yet'}>
            <input type="checkbox" checked={keepOnDevice && deviceReady} disabled={!deviceReady} onChange={(e) => setKeepOnDevice(e.target.checked)} />
            <span className="lock-track" aria-hidden="true" />
            <span className="lock-text"><span className="lock-long">Keep it on this device</span><span className="lock-short">On this device</span></span>
          </label>
          <button type="button" className="text-btn" onClick={() => setDialog('how')}>How it works</button>
        </div>
      </header>

      <main>
        <h1 className="sr-only">NumberLens: see what the numbers mean</h1>

        <section className="capture" aria-label="Show NumberLens something">
          <input
            ref={fileInput} type="file" accept="image/*" capture="environment" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPhoto(f); e.target.value = '' }}
          />
          {/* On the opening screen the one camera button is the large one below; a second one here would compete with it. */}
          {started && (
            <button type="button" className="btn btn-primary" disabled={!canRead} onClick={openCamera}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              Show it a bill, receipt or tag
            </button>
          )}
          <div className="say">
            <label htmlFor="say" className="sr-only">Or type what you see</label>
            <input id="say" value={typed} onChange={(e) => setPasted(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void onPaste()}
              placeholder="or type it: Gas bill $61.30 due 5 December" disabled={!canRead} />
            <button type="button" className="btn" disabled={!canRead || !typed.trim()} onClick={() => void onPaste()}>Read</button>
          </div>
          <p className="privacy">
            {keepOnDevice && deviceReady
              ? 'Private: what you show is read on this device and never uploaded.'
              : deviceReady
                ? 'Not private: reads use Google’s cloud, which is faster. Switch on “Keep it on this device” for bills and bank messages.'
                : 'This device cannot read by itself. Text is read in Google’s cloud, and you are asked before any photo is sent.'}
            {firebaseConfigured && device === 'downloadable' && download === null && (
              <> <button type="button" className="text-btn" onClick={() => void onDownload()}>Get the on-device reader</button></>
            )}
          </p>
          {!firebaseConfigured && <p className="status">Reading is switched off until this copy is connected to Firebase. You can still type the numbers in.</p>}
          {download !== null && (
            <div className="status" role="status">
              Getting the on-device reader. {Math.round(download * 100)} out of 100 done.
              <div className="progress"><span style={{ width: `${download * 100}%` }} /></div>
            </div>
          )}
          {downloadError && <p className="status status-warn" role="alert">The on-device reader could not be downloaded. Check there is free disk space and a connection, then try again.</p>}
          {read.s === 'reading' && <p className="status" role="status"><span className="pulse" />{read.what}…</p>}
          {read.s === 'failed' && <p className="status status-warn" role="alert">{read.message}</p>}
        </section>

        {/* The five questions appear once there is an answer to switch between. Before that, the examples below do that job. */}
        {started && (
          <div className="modes" role="tablist" aria-label="What do you want to know?" onKeyDown={onTabKey}>
            {KINDS.map((k) => (
              <button type="button" key={k.id} id={`tab-${k.id}`} role="tab" aria-selected={kind === k.id} aria-controls="stage"
                tabIndex={kind === k.id ? 0 : -1} className="mode" onClick={() => pickKind(k.id)}>{k.label}</button>
            ))}
          </div>
        )}

        <div className={`work${checkShown ? '' : ' work-solo'}`}>
          <section id="stage" role="tabpanel" aria-labelledby={`tab-${kind}`} className={`stage${told?.tone === 'warn' ? ' stage-warn' : ''}`} ref={stageRef}>
            {read.s === 'reading' && photoUrl ? (
              <div className="freeze">
                <div className="freeze-frame"><img src={photoUrl} alt="The photo being read" /><span className="scan" aria-hidden="true" /></div>
                <p className="freeze-text">{read.what}…</p>
              </div>
            ) : told ? (
              <>
                {photoUrl && (
                  <div className="from-photo">
                    <img src={photoUrl} alt="The photo these numbers were read from" />
                    <div>
                      <p className="from-photo-title">Read from your photo</p>
                      <button type="button" className="text-btn" onClick={() => { setCheckOpen(true); requestAnimationFrame(() => document.getElementById('check-h')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })) }}>
                        Check the numbers against it
                      </button>
                    </div>
                  </div>
                )}
                <div aria-live="polite" aria-atomic="true" className="say-it">
                  <p className="headline">{told.headline}</p>
                  <p className="detail">{told.detail}</p>
                  {told.notes.map((n, i) => <p key={i} className={`fact fact-${n.tone}`}>{n.tone === 'warn' && <b>Check: </b>}{n.text}</p>)}
                </div>
                {/* One-tap choices change the answer without anyone having to type a number. */}
                <Picture key={buildKey} answer={told.answer} currency={draft.currency} spoken={spoken} onToggleItem={toggleItem}
                  sharing={told.answer.kind === 'total' && told.answer.items.length > 0 && (
                    <>
                      <Choices label="People sharing the bill" value={draft.total.people}
                        options={[['', 'Just me'], ['2', '2 people'], ['3', '3 people'], ['4', '4 people'], ['5', '5 people'], ['6', '6 people']]}
                        onPick={(people) => setDraft({ ...draft, total: { ...draft.total, people } })} />
                      <Choices label="Tip to add" value={draft.total.tipPercent}
                        options={[['', 'No tip'], ['10', '10%'], ['15', '15%'], ['20', '20%']]}
                        onPick={(tipPercent) => setDraft({ ...draft, total: { ...draft.total, tipPercent } })} />
                    </>
                  )} />
                {told.answer.kind === 'time' && told.answer.r.missedBy === undefined && (
                  <Choices label="How long it takes me to get there" value={draft.time.travel}
                    options={[['', 'Not needed'], ['5', '5 min'], ['10', '10 min'], ['15', '15 min'], ['20', '20 min'], ['30', '30 min'], ['45', '45 min']]}
                    onPick={(travel) => setDraft({ ...draft, time: { ...draft.time, travel } })} />
                )}
                {told.anchor && told.anchorAmount !== undefined && (
                  <Yardstick match={told.anchor} amount={formatMoney(told.anchorAmount, draft.currency)} onEdit={() => setDialog('yard')} />
                )}
                <div className="stage-foot">
                  <button type="button" className="btn btn-quiet" onClick={speak}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10z" /><path d="M16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11" /></svg>
                    Hear it
                  </button>
                  <button type="button" className="btn btn-quiet" aria-pressed={counting} onClick={() => void countWithMe()}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h3v10H5zM10.5 7h3v10h-3zM16 7h3v10h-3z" /></svg>
                    {counting ? 'Stop counting' : 'Count with me'}
                  </button>
                  {kind === 'bill' && (
                    <button type="button" className="btn btn-quiet" disabled={billSaved} onClick={() => setBills(addBill(bills, thisBill))}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4z" /></svg>
                      {billSaved ? 'Saved to your bills' : 'Save this bill'}
                    </button>
                  )}
                  <Meter source={readSource} sentBytes={sentBytes} />
                </div>
                {kind === 'bill' && bills.length > 0 && <BillList bills={sortBills(bills, today0)} today={today0} onOpen={openBill} onPaid={(id) => setBills(removeBill(bills, id))} />}
              </>
            ) : !started ? (
              <div className="start">
                <p className="start-title">Show me a bill, a receipt or a price tag.</p>
                <p className="start-text">I read the numbers and turn the answer into a picture you can count. Every sum is done by plain code, not AI.</p>
                <button type="button" className="btn btn-primary btn-big" disabled={!canRead} onClick={openCamera}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                  Show it something
                </button>
                <p className="start-or">Or start from an example:</p>
                <div className="start-examples">
                  {KINDS.map((k) => {
                    const ex = EXAMPLES.find((x) => x.kind === k.id)!
                    return (
                      <button type="button" key={k.id} className="start-example" onClick={() => startWith(k.id)}>
                        <strong>{ex.title}</strong><span>{ex.hint}</span>
                      </button>
                    )
                  })}
                </div>
                {bills.length > 0 && <BillList bills={sortBills(bills, today0)} today={today0} onOpen={openBill} onPaid={(id) => setBills(removeBill(bills, id))} />}
              </div>
            ) : (
              <div className="empty">
                <svg viewBox="0 0 120 60" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <rect key={i} x={2 + i * 12} y="14" width="9" height="32" rx="2" />)}</svg>
                <p className="empty-title">Nothing to show yet</p>
                <p aria-live="polite">{outcome.need ?? 'Fill in the numbers, or use the example.'}</p>
                <button type="button" className="btn" onClick={fillExample}>Show me an example</button>
              </div>
            )}
          </section>

          <section className={`check${checkShown ? ' check-open' : ''}`} aria-labelledby="check-h">
            <h2 id="check-h">
              {mustCheck ? (
                <span className="check-toggle check-fixed">{told ? 'Please check the marked numbers' : checkTitle}</span>
              ) : (
                <button type="button" className="check-toggle" aria-expanded={checkShown} aria-controls="check-body" onClick={() => setCheckOpen(!checkShown)}>
                  {checkTitle}
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              )}
            </h2>
            <div id="check-body" className="check-body">
              {photoUrl && (
                <div className={`photo${photoBig ? ' photo-big' : ''}`}>
                  <button type="button" className="photo-frame" onClick={() => setPhotoBig((b) => !b)} aria-label={photoBig ? 'Make the photo smaller' : 'Make the photo bigger'}>
                    <img src={photoUrl} alt="The photo you showed" />
                  </button>
                  <div className="photo-bar">
                    <span>Tap the photo to {photoBig ? 'shrink it' : 'make it bigger'}.</span>
                    <button type="button" className="text-btn" onClick={clearPhoto}>Remove</button>
                  </div>
                </div>
              )}
              <Editor kind={kind} draft={draft} onChange={edit} problems={outcome.problems} unsure={unsure} />
              {kind === 'total' && (
                <label className="tick">
                  <input type="checkbox" checked={addToBasket} onChange={(e) => setAddToBasket(e.target.checked)} />
                  <span><strong>Keep adding to this list</strong><span>Each new photo or sentence adds its prices here, so you can go round the shop item by item.</span></span>
                </label>
              )}
              <button type="button" className="text-btn" onClick={fillExample}>Fill in an example</button>
            </div>
          </section>
        </div>
      </main>

      <footer className="foot">
        NumberLens is an aid, not advice. Check important amounts with someone you trust. Open source under Apache 2.0.
      </footer>

      <Camera key={dialog === 'camera' ? 'on' : 'off'} open={dialog === 'camera'} onClose={() => setDialog(null)} onPhoto={(b) => { setDialog(null); void onPhoto(b) }} onChoose={() => { setDialog(null); fileInput.current?.click() }} />

      <Modal open={read.s === 'consent'} onClose={() => setRead({ s: 'idle' })} title="This device can’t read this photo by itself" alert>
        <p>NumberLens can send this one photo to Google’s cloud to be read. NumberLens does not keep it. For private papers, typing the numbers in is safer.</p>
        <div className="modal-actions">
          <button type="button" className="btn btn-primary" onClick={() => read.s === 'consent' && void onConsent(read.photo)}>Send this photo</button>
          <button type="button" className="btn" onClick={() => setRead({ s: 'idle' })}>No, I’ll type it</button>
        </div>
      </Modal>

      <Modal open={dialog === 'yard'} onClose={() => setDialog(null)} title="Your yardsticks">
        <p>Amounts you already have a feel for, in {draft.currency}. Prices are compared to these. The ones here are only examples: change them to yours.</p>
        <div className="yards">
          {anchors.map((a, i) => (
            <label key={a.id} className="yard-field">
              <span>{capitalise(a.label)} costs</span>
              <input inputMode="decimal" placeholder="0" value={anchorText[a.id] ?? (a.amount ? String(a.amount / 100) : '')} onChange={(e) => setAnchorAmount(i, e.target.value)} />
            </label>
          ))}
        </div>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={() => setDialog(null)}>Done</button></div>
      </Modal>

      <Modal open={dialog === 'how'} onClose={() => setDialog(null)} title="How it works, and where your numbers go" wide>
        <p>NumberLens reads the numbers, then plain code does every sum and writes every sentence. This table is the same one the code uses to decide where a read happens.</p>
        <table className="routes">
          <thead><tr><th scope="col">When</th><th scope="col">Job</th><th scope="col">Where</th><th scope="col">Why</th></tr></thead>
          <tbody>
            {Object.values(ROUTES).map((r) => (
              <tr key={r.id}><td>{r.when}</td><th scope="row">{r.job}</th><td>{r.where}</td><td>{r.why}</td></tr>
            ))}
            {NO_MODEL_JOBS.map((r) => (
              <tr key={r.job}><td>Always</td><th scope="row">{r.job}</th><td>{r.where}</td><td>{r.why}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={() => setDialog(null)}>Close</button></div>
      </Modal>
    </div>
  )
}

/** Saved bills, soonest first, each with the days left drawn as a short bar. Kept on this device only. */
function BillList({ bills, today, onOpen, onPaid }: { bills: SavedBill[]; today: Ymd; onOpen: (b: SavedBill) => void; onPaid: (id: string) => void }) {
  return (
    <section className="bills" aria-labelledby="bills-h">
      <h2 id="bills-h">Your bills <span>kept on this device only</span></h2>
      <ul>
        {bills.map((b) => {
          const days = daysLeft(b, today)
          const late = days !== null && days < 0
          const cents = parseMoney(b.amount)
          // The bar is the days left: a month away is a full bar, and it empties as the day comes. (Late is a full bar in the warning colour.)
          const fill = days === null ? 0 : late ? 1 : Math.max(0.04, Math.min(days, 30) / 30)
          return (
            <li key={b.id} className={late ? 'bill-late' : days !== null && days <= 3 ? 'bill-soon' : ''}>
              <button type="button" className="bill-open" onClick={() => onOpen(b)} aria-label={`${b.label || 'Bill'}, ${cents !== null ? formatMoney(cents, b.currency) : b.amount}, ${whenWords(days)}. Open.`}>
                <span className="bill-name">{b.label || 'Bill'}</span>
                <span className="bill-amount">{cents !== null ? formatMoney(cents, b.currency) : b.amount}</span>
                <span className="bill-when">{whenWords(days)}</span>
                <span className="bill-track" aria-hidden="true"><span style={{ width: `${fill * 100}%` }} /></span>
              </button>
              <button type="button" className="btn btn-quiet bill-paid" onClick={() => onPaid(b.id)} aria-label={`Mark ${b.label || 'this bill'} as paid and remove it`}>Paid</button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * A native <dialog>, opened with showModal(): the browser traps focus inside
 * it, closes it on Escape, and returns focus to where it was.
 */
function Modal({ open, onClose, title, alert, wide, children }: { open: boolean; onClose: () => void; title: string; alert?: boolean; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) {
      el.showModal()
      // Start at the top, on the heading, not on the first button at the bottom of a long dialog.
      el.scrollTop = 0
      el.querySelector<HTMLElement>('h2')?.focus()
    }
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog ref={ref} className={`modal${wide ? ' modal-wide' : ''}`} role={alert ? 'alertdialog' : undefined} aria-labelledby={id}
      onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <h2 id={id} tabIndex={-1}>{title}</h2>
      {children}
    </dialog>
  )
}

/**
 * Where the numbers came from, drawn as two places with one lit. The hybrid split, made visible.
 * Numbers typed by hand light neither: no model read anything.
 */
/** A row of one-tap choices. The one in use is pressed; a typed value that matches none leaves all unpressed. */
function Choices({ label, value, options, onPick }: { label: string; value: string; options: [value: string, text: string][]; onPick: (value: string) => void }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      <span className="choices-label">{label}</span>
      <div className="choices-row">
        {options.map(([v, text]) => (
          <button type="button" key={v} className="choice" aria-pressed={value.trim() === v} onClick={() => onPick(v)}>{text}</button>
        ))}
      </div>
    </div>
  )
}

function Meter({ source, sentBytes }: { source: Source | 'hand'; sentBytes: number | null }) {
  const phone = isNative()
  const text = source === 'device' ? `Read on this ${phone ? 'phone' : 'device'}. Nothing was uploaded.`
    : source === 'cloud' ? `Read in Google’s cloud.${sentBytes ? ` One photo was sent (${Math.max(1, Math.round(sentBytes / 1024))} KB).` : ' Your text was sent.'}`
      : 'Typed by you. Nothing was read by AI, and nothing was sent.'
  return (
    <div className="meter">
      <div className="meter-path" aria-hidden="true">
        <span className={`node${source === 'device' ? ' node-on' : ''}`}>
          {phone
            ? <svg viewBox="0 0 24 24"><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></svg>
            : <svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></svg>}
          This {phone ? 'phone' : 'device'}
        </span>
        <span className={`wire${source === 'cloud' ? ' wire-on' : ''}`} />
        <span className={`node${source === 'cloud' ? ' node-on node-cloud' : ''}`}>
          <svg viewBox="0 0 24 24"><path d="M7 18a4 4 0 010-8 5.5 5.5 0 0110.6 1.5A3.5 3.5 0 0117 18z" /></svg>Cloud
        </span>
      </div>
      <p className="meter-text">{text} Sums done by plain code, not AI.</p>
    </div>
  )
}

/**
 * A live viewfinder. Tapping the shutter freezes the frame at once, so a
 * shaky hand does not blur it. If the camera cannot be used, or the person
 * prefers, a photo can be chosen instead.
 */
function Camera({ open, onClose, onPhoto, onChoose }: { open: boolean; onClose: () => void; onPhoto: (photo: Blob) => void; onChoose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const canUseCamera = Boolean(navigator.mediaDevices?.getUserMedia)
  const [state, setState] = useState<'starting' | 'live' | 'blocked'>(canUseCamera ? 'starting' : 'blocked')
  useEffect(() => {
    if (!open || !canUseCamera) return
    let stream: MediaStream | null = null
    let gone = false
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (gone) { s.getTracks().forEach((t) => t.stop()); return }
        stream = s
        if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => {}) }
        setState('live')
      })
      .catch(() => setState('blocked'))
    return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [open, canUseCamera])

  function shoot() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    canvas.toBlob((b) => { if (b) onPhoto(b) }, 'image/jpeg', 0.92)
  }

  return (
    <Modal open={open} onClose={onClose} title="Point at the numbers" wide>
      <div className="finder">
        <video ref={video} playsInline muted aria-label="Camera view" hidden={state === 'blocked'} />
        {state === 'starting' && <p className="finder-note">Starting the camera…</p>}
        {state === 'blocked' && <p className="finder-note">The camera is not available here. You can choose a photo instead.</p>}
        {state === 'live' && <span className="finder-frame" aria-hidden="true" />}
      </div>
      <p className="finder-tip">Fill the frame with one thing: one receipt, one tag, or the one line of a departure board you want.</p>
      <div className="finder-actions">
        <button type="button" className="shutter" disabled={state !== 'live'} onClick={shoot} aria-label="Take the photo"><span /></button>
        <button type="button" className="btn" onClick={onChoose}>Choose a photo instead</button>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

/** A promise that something else settles later. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {}
  const promise = new Promise<void>((r) => { resolve = r })
  return { promise, resolve }
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
