import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { firebaseConfigured, getFirebase, remoteString } from './ai/firebase'
import {
  DeviceModelMissing, deviceModelStatus, downloadDeviceModel, preparePhoto, type DeviceStatus, type Source,
} from './ai/models'
import { NeedsConsent, readPhoto, readPhotoInCloud, readText, today, type ReadResult } from './ai/read'
import { NO_MODEL_JOBS, ROUTES } from './ai/routes'
import { Editor } from './components/Editor'
import { Picture, Yardstick } from './components/Pictures'
import { formatMoney, parseMoney, type Anchor } from './engine/engine'
import {
  applyReading, emptyDraft, EXAMPLES, loadAnchors, saveAnchors, tell, type Draft, type Kind,
} from './lib/draft'

const KINDS: { id: Kind; label: string }[] = [
  { id: 'discount', label: 'Sale price' },
  { id: 'compare', label: 'Which is cheaper' },
  { id: 'total', label: 'Do I have enough' },
  { id: 'time', label: 'How long until' },
  { id: 'bill', label: 'A bill to pay' },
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
  const [kind, setKind] = useState<Kind>('discount')
  const [draft, setDraft] = useState<Draft>(() => EXAMPLES[0].fill(emptyDraft()))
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
  const [pasted, setPasted] = useState('')
  const [addToBasket, setAddToBasket] = useState(false)
  const [checkOpen, setCheckOpen] = useState(false)
  const [dialog, setDialog] = useState<'how' | 'yard' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const stageRef = useRef<HTMLElement>(null)

  // Start Firebase at page load so App Check and Remote Config are ready before the first read.
  useEffect(() => {
    getFirebase()
    void deviceModelStatus().then((status) => {
      setDevice(status)
      // Private by default wherever the device can actually do the reading itself.
      setKeepOnDevice(status === 'available')
    })
  }, [])

  const deviceReady = device === 'available'
  const outcome = useMemo(() => tell(kind, draft, anchors, today()), [kind, draft, anchors])
  const told = outcome.told
  const spoken = told ? [told.headline, told.detail, ...told.notes.map((n) => n.text)].join(' ') : ''

  function edit(next: Draft) {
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

  function finishRead(result: ReadResult, from: 'photo' | 'text') {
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
    const next = applyReading(draft, r, adding)
    if (next.currency !== draft.currency) { setAnchors(loadAnchors(next.currency)); setAnchorText({}) }
    setDraft(next)
    setKind(r.kind)
    setUnsure(new Set(r.unsure))
    setReadSource(result.source)
    setRead({ s: 'idle' })
    // Anything the reader was unsure of needs the person's eyes: open the check panel for them.
    setCheckOpen(r.unsure.length > 0)
    requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }

  async function onPhoto(file: Blob) {
    clearPhoto()
    setUnsure(new Set())
    let photo: Blob
    try {
      photo = await preparePhoto(file)
    } catch {
      setRead({ s: 'failed', message: 'That file could not be opened as a photo. Try a different one.' })
      return
    }
    setPhotoUrl(URL.createObjectURL(photo))
    setRead({ s: 'reading', what: keepOnDevice ? 'Reading the photo on this device' : 'Reading the photo' })
    try {
      finishRead(await readPhoto(photo, { keepOnDevice, deviceReady }), 'photo')
    } catch (e) {
      if (e instanceof NeedsConsent) {
        if (remoteString('cloud_photo_enabled') === 'false') setRead({ s: 'failed', message: 'This device cannot read photos by itself, and cloud reading is switched off right now. You can type the numbers in.' })
        else setRead({ s: 'consent', photo })
      } else if (keepOnDevice) {
        setRead({ s: 'failed', message: `The photo could not be read on this device${e instanceof DeviceModelMissing ? '' : ' this time'}. ${NOTHING_SENT} You can try again or type the numbers in.` })
      } else {
        setRead({ s: 'failed', message: busy429(e) ? BUSY : 'Reading the photo did not work this time. You can try again or type the numbers in.' })
      }
    }
  }

  async function onConsent(photo: Blob) {
    setRead({ s: 'reading', what: 'Reading the photo in the cloud' })
    try {
      finishRead(await readPhotoInCloud(photo), 'photo')
    } catch (e) {
      setRead({ s: 'failed', message: busy429(e) ? BUSY : 'The cloud could not be reached. Check your connection, or type the numbers in.' })
    }
  }

  async function onPaste() {
    if (!pasted.trim()) return
    clearPhoto()
    setUnsure(new Set())
    setRead({ s: 'reading', what: keepOnDevice ? 'Reading your text on this device' : 'Reading your text' })
    try {
      finishRead(await readText(pasted, { keepOnDevice, deviceReady }), 'text')
    } catch (e) {
      setRead({
        s: 'failed',
        message: keepOnDevice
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

  function speak() {
    if (!spoken || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(spoken))
  }

  function pickKind(next: Kind) {
    setKind(next)
    setUnsure(new Set())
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
    const id = anchors[i].id
    setAnchorText((t) => ({ ...t, [id]: textValue }))
    const cents = textValue.trim() === '' ? 0 : parseMoney(textValue)
    if (cents === null || cents < 0) return
    const next = anchors.map((x, j) => (j === i ? { ...x, amount: cents } : x))
    setAnchors(next)
    saveAnchors(draft.currency, next)
  }

  const busy = read.s === 'reading'
  const canRead = firebaseConfigured && !busy
  const example = EXAMPLES.find((x) => x.kind === kind)!

  return (
    <div className="app">
      <header className="bar">
        <a className="mark" href="/" aria-label="NumberLens home">
          <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="14" cy="14" r="9" /><path d="M21 21l7 7" /><path d="M10 16h8M10 12h5" /></svg>
          <span className="mark-name">NumberLens</span>
        </a>
        <div className="bar-end">
          <label className={`lock${deviceReady ? '' : ' lock-off'}`} title={deviceReady ? undefined : 'This device cannot read by itself yet'}>
            <input type="checkbox" checked={keepOnDevice && deviceReady} disabled={!deviceReady} onChange={(e) => setKeepOnDevice(e.target.checked)} />
            <span className="lock-track" aria-hidden="true" />
            <span className="lock-text">Keep it on this device</span>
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
          <button type="button" className="btn btn-primary" disabled={!canRead} onClick={() => fileInput.current?.click()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
            Photo of a tag, receipt or bill
          </button>
          <div className="say">
            <label htmlFor="say" className="sr-only">Or type what you see</label>
            <input id="say" value={pasted} onChange={(e) => setPasted(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void onPaste()}
              placeholder="or type it: Jacket was $40, now 30% off" disabled={!canRead} />
            <button type="button" className="btn" disabled={!canRead || !pasted.trim()} onClick={() => void onPaste()}>Read</button>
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

        <div className="modes" role="tablist" aria-label="What do you want to know?" onKeyDown={onTabKey}>
          {KINDS.map((k) => (
            <button type="button" key={k.id} id={`tab-${k.id}`} role="tab" aria-selected={kind === k.id} aria-controls="stage"
              tabIndex={kind === k.id ? 0 : -1} className="mode" onClick={() => pickKind(k.id)}>{k.label}</button>
          ))}
        </div>

        <div className="work">
          <section id="stage" role="tabpanel" aria-labelledby={`tab-${kind}`} className={`stage${told?.tone === 'warn' ? ' stage-warn' : ''}`} ref={stageRef}>
            {told ? (
              <>
                <div aria-live="polite" aria-atomic="true" className="say-it">
                  <p className="headline">{told.headline}</p>
                  <p className="detail">{told.detail}</p>
                  {told.notes.map((n, i) => <p key={i} className={`fact fact-${n.tone}`}>{n.tone === 'warn' && <b>Check: </b>}{n.text}</p>)}
                </div>
                <Picture answer={told.answer} currency={draft.currency} spoken={spoken} />
                {told.anchor && told.anchorAmount !== undefined && (
                  <Yardstick match={told.anchor} amount={formatMoney(told.anchorAmount, draft.currency)} onEdit={() => setDialog('yard')} />
                )}
                <div className="stage-foot">
                  <button type="button" className="btn btn-quiet" onClick={speak}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10z" /><path d="M16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11" /></svg>
                    Hear it
                  </button>
                  <p className="trail">
                    Numbers {readSource === 'hand' ? 'typed by you' : readSource === 'device' ? 'read on this device' : 'read in the cloud'}. Sums done by plain code, not AI.
                  </p>
                </div>
              </>
            ) : (
              <div className="empty">
                <svg viewBox="0 0 120 60" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <rect key={i} x={2 + i * 12} y="14" width="9" height="32" rx="2" />)}</svg>
                <p className="empty-title">Nothing to show yet</p>
                <p aria-live="polite">{outcome.need ?? 'Fill in the numbers, or use the example.'}</p>
                <button type="button" className="btn" onClick={() => { clearPhoto(); setUnsure(new Set()); edit(example.fill(draft)) }}>Show me an example</button>
              </div>
            )}
          </section>

          <section className={`check${checkOpen ? ' check-open' : ''}`} aria-labelledby="check-h">
            <h2 id="check-h">
              <button type="button" className="check-toggle" aria-expanded={checkOpen} aria-controls="check-body" onClick={() => setCheckOpen((o) => !o)}>
                {photoUrl ? 'Check the numbers against your photo' : 'Check or change the numbers'}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
              </button>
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
              <button type="button" className="text-btn" onClick={() => { clearPhoto(); setUnsure(new Set()); edit(example.fill(draft)) }}>Fill in an example</button>
            </div>
          </section>
        </div>
      </main>

      <footer className="foot">
        NumberLens is an aid, not advice. Check important amounts with someone you trust. Open source under Apache 2.0.
      </footer>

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
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog ref={ref} className={`modal${wide ? ' modal-wide' : ''}`} role={alert ? 'alertdialog' : undefined} aria-labelledby={id}
      onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  )
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
