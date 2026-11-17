import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { firebaseConfigured, getFirebase, remoteString } from './ai/firebase'
import {
  DeviceModelMissing, deviceModelStatus, downloadDeviceModel, preparePhoto, type DeviceStatus, type Source,
} from './ai/models'
import { readPhotoInCloud, readPhotoOnDevice, readText, today, type ReadResult } from './ai/read'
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
const busy429 = (e: unknown) => /\b429\b|quota|rate.?limit/i.test(String((e as Error)?.message ?? e))
const BUSY = 'The cloud reader is busy right now. Wait a minute and try again, or type the numbers in below.'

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
  const fileInput = useRef<HTMLInputElement>(null)
  const answerRef = useRef<HTMLElement>(null)
  const consentRef = useRef<HTMLDivElement>(null)
  const beforeConsent = useRef<HTMLElement | null>(null)

  // Start Firebase at page load so App Check and Remote Config are ready before the first read.
  useEffect(() => {
    getFirebase()
    void deviceModelStatus().then((status) => {
      setDevice(status)
      // Private by default wherever the device can actually do the reading itself.
      setKeepOnDevice(status === 'available')
    })
  }, [])

  // Yardsticks belong to a currency: 15 means something different in dollars and in yen.
  useEffect(() => { setAnchors(loadAnchors(draft.currency)); setAnchorText({}) }, [draft.currency])

  const outcome = useMemo(() => tell(kind, draft, anchors, today()), [kind, draft, anchors])
  const told = outcome.told
  const spoken = told ? [told.headline, told.detail, ...told.notes.map((n) => n.text)].join(' ') : ''

  // Move keyboard focus into the consent dialog when it opens, and back when it closes.
  useEffect(() => {
    if (read.s === 'consent') {
      beforeConsent.current = document.activeElement as HTMLElement | null
      consentRef.current?.querySelector<HTMLElement>('button')?.focus()
    } else if (beforeConsent.current) {
      beforeConsent.current.focus?.()
      beforeConsent.current = null
    }
  }, [read.s])

  function edit(next: Draft) {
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
          ? 'I could not find numbers I trust in that photo. Try a closer, sharper one, or type the numbers in below.'
          : 'I could not find numbers I trust in that text. Try saying it more simply, or type the numbers in below.',
      })
      return
    }
    const r = result.reading
    setDraft((d) => applyReading(d, r))
    setKind(r.kind)
    setUnsure(new Set(r.unsure))
    setReadSource(result.source)
    setRead({ s: 'idle' })
    // On a narrow screen the answer sits below the form: bring it into view.
    requestAnimationFrame(() => {
      if (window.matchMedia('(max-width: 880px)').matches) answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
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
    setRead({ s: 'reading', what: 'Reading the photo on this device' })
    try {
      finishRead(await readPhotoOnDevice(photo), 'photo')
    } catch (e) {
      const cloudAllowed = !keepOnDevice && remoteString('cloud_photo_enabled') !== 'false'
      if (cloudAllowed) setRead({ s: 'consent', photo })
      else if (e instanceof DeviceModelMissing) {
        setRead({ s: 'failed', message: `This device cannot read photos by itself, and "Keep it on this device" is on. ${NOTHING_SENT} You can type the numbers in below.` })
      } else {
        setRead({ s: 'failed', message: `The photo could not be read on this device this time. ${NOTHING_SENT} You can try again or type the numbers in below.` })
      }
    }
  }

  async function onConsent(photo: Blob) {
    setRead({ s: 'reading', what: 'Reading the photo in the cloud' })
    try {
      finishRead(await readPhotoInCloud(photo), 'photo')
    } catch (e) {
      setRead({ s: 'failed', message: busy429(e) ? BUSY : 'The cloud could not be reached. Check your connection, or type the numbers in below.' })
    }
  }

  async function onPaste() {
    if (!pasted.trim()) return
    clearPhoto()
    setUnsure(new Set())
    setRead({ s: 'reading', what: keepOnDevice ? 'Reading your text on this device' : 'Reading your text' })
    try {
      finishRead(await readText(pasted, keepOnDevice), 'text')
    } catch (e) {
      setRead({
        s: 'failed',
        message: keepOnDevice
          ? e instanceof DeviceModelMissing
            ? `This device cannot read text by itself, and "Keep it on this device" is on. ${NOTHING_SENT} Turn the switch off, or type the numbers in below.`
            : `The text could not be read on this device this time. ${NOTHING_SENT} You can try again or type the numbers in below.`
          : busy429(e) ? BUSY : 'Reading the text did not work this time. Check your connection, or type the numbers in below.',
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

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = KINDS.findIndex((k) => k.id === kind)
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % KINDS.length
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + KINDS.length) % KINDS.length
          : e.key === 'Home' ? 0 : e.key === 'End' ? KINDS.length - 1 : -1
    if (next === -1) return
    e.preventDefault()
    setKind(KINDS[next].id)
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
  const deviceReady = device === 'available'

  return (
    <div className="page">
      <header className="top">
        <a className="mark" href="/" aria-label="NumberLens home">
          <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="14" cy="14" r="9" /><path d="M21 21l7 7" /><path d="M10 16h8M10 12h5" /></svg>
          NumberLens
        </a>
        <DevicePill device={device} />
      </header>

      <section className="intro">
        <h1>See what the numbers mean.</h1>
        <p>Show NumberLens a price tag, a receipt, a timetable or a bill. It reads the numbers, does the sums in plain code, and turns the answer into a picture.</p>
      </section>

      <main>
        <div className="work">
          <div className="left">
            <section className="panel" aria-labelledby="show-h">
              <h2 id="show-h">Show me</h2>

              <div className="capture">
                <input
                  ref={fileInput} type="file" accept="image/*" capture="environment" hidden
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPhoto(f); e.target.value = '' }}
                />
                <button type="button" className="btn btn-primary" disabled={!canRead} onClick={() => fileInput.current?.click()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                  Take or choose a photo
                </button>
                <div className="paste">
                  <label htmlFor="paste">or type what you see</label>
                  <div className="paste-row">
                    <input id="paste" value={pasted} onChange={(e) => setPasted(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void onPaste()}
                      placeholder="Jacket was $40, now 30% off" disabled={!canRead} />
                    <button type="button" className="btn" disabled={!canRead || !pasted.trim()} onClick={() => void onPaste()}>Read</button>
                  </div>
                </div>

                <label className={`switch${deviceReady ? '' : ' switch-off'}`}>
                  <input type="checkbox" checked={keepOnDevice} onChange={(e) => setKeepOnDevice(e.target.checked)} />
                  <span className="switch-track" aria-hidden="true" />
                  <span className="switch-text">
                    <strong>Keep it on this device</strong>
                    <span>
                      {deviceReady
                        ? 'For bills, bank messages and anything private. Nothing you show is uploaded.'
                        : 'This device cannot read by itself yet, so with this on you would type the numbers in.'}
                    </span>
                  </span>
                </label>
              </div>

              {!firebaseConfigured && (
                <p className="note">Reading photos and text is switched off until this copy is connected to Firebase. Everything below works by typing.</p>
              )}
              {firebaseConfigured && device === 'downloadable' && download === null && (
                <p className="note">
                  This browser can read photos without sending them anywhere, after a one-time download.{' '}
                  <button type="button" className="link" onClick={() => void onDownload()}>Get the on-device reader</button>
                </p>
              )}
              {download !== null && (
                <div className="note" role="status">
                  Getting the on-device reader. {Math.round(download * 100)} out of 100 done.
                  <div className="bar bar-thin"><div className="seg seg-solid" style={{ width: `${download * 100}%` }} /></div>
                </div>
              )}
              {downloadError && (
                <p className="status status-warn" role="alert">The on-device reader could not be downloaded. Check there is free disk space and a connection, then try again.</p>
              )}

              {read.s === 'reading' && <p className="status" role="status"><span className="pulse" />{read.what}…</p>}
              {read.s === 'failed' && <p className="status status-warn" role="alert">{read.message}</p>}
              {read.s === 'consent' && (
                <div className="consent" role="alertdialog" aria-modal="false" aria-labelledby="consent-h" aria-describedby="consent-p" ref={consentRef}
                  onKeyDown={(e) => { if (e.key === 'Escape') setRead({ s: 'idle' }) }}>
                  <h3 id="consent-h">This device can’t read this photo by itself</h3>
                  <p id="consent-p">NumberLens can send this one photo to Google’s cloud to be read. NumberLens does not keep it. For private papers, typing the numbers in is safer.</p>
                  <div className="consent-actions">
                    <button type="button" className="btn btn-primary" onClick={() => void onConsent(read.photo)}>Send this photo</button>
                    <button type="button" className="btn" onClick={() => setRead({ s: 'idle' })}>No, I’ll type it</button>
                  </div>
                </div>
              )}

              <div className="examples">
                <span className="examples-label">Or try one</span>
                {EXAMPLES.map((ex) => (
                  <button type="button" key={ex.kind} className="chip" onClick={() => { clearPhoto(); setUnsure(new Set()); setKind(ex.kind); edit(ex.fill(draft)) }}>
                    <strong>{ex.title}</strong>
                    <span>{ex.hint}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="panel" aria-labelledby="read-h">
              <div className="panel-head">
                <h2 id="read-h">What I read</h2>
                <span className="muted">{photoUrl ? 'Check it against your photo.' : 'Fix anything that looks wrong.'}</span>
              </div>

              {photoUrl && (
                <div className={`photo${photoBig ? ' photo-big' : ''}`}>
                  <button type="button" className="photo-frame" onClick={() => setPhotoBig((b) => !b)} aria-label={photoBig ? 'Make the photo smaller' : 'Make the photo bigger'}>
                    <img src={photoUrl} alt="The photo you showed" />
                  </button>
                  <div className="photo-bar">
                    <span>{photoBig ? 'Tap the photo to shrink it.' : 'Tap the photo to make it bigger.'}</span>
                    <button type="button" className="link" onClick={clearPhoto}>Remove photo</button>
                  </div>
                </div>
              )}

              <div className="tabs" role="tablist" aria-label="Kind of question" onKeyDown={onTabKey}>
                {KINDS.map((k) => (
                  <button type="button" key={k.id} id={`tab-${k.id}`} role="tab" aria-selected={kind === k.id} aria-controls="editor-panel"
                    tabIndex={kind === k.id ? 0 : -1} className="tab" onClick={() => setKind(k.id)}>{k.label}</button>
                ))}
              </div>
              <div id="editor-panel" role="tabpanel" aria-labelledby={`tab-${kind}`}>
                <Editor kind={kind} draft={draft} onChange={edit} problems={outcome.problems} unsure={unsure} />
              </div>
            </section>
          </div>

          <section className={`answer${told?.tone === 'warn' ? ' answer-warn' : ''}`} aria-labelledby="answer-h" ref={answerRef}>
            <h2 id="answer-h" className="eyebrow">The answer</h2>
            {told ? (
              <>
                <div aria-live="polite" aria-atomic="true">
                  <p className="headline">{told.headline}</p>
                  <p className="detail">{told.detail}</p>
                  {told.notes.map((n, i) => <p key={i} className={`fact fact-${n.tone}`}>{n.text}</p>)}
                </div>
                <Picture answer={told.answer} currency={draft.currency} spoken={spoken} />
                {told.anchor && told.anchorAmount !== undefined && (
                  <Yardstick match={told.anchor} amount={formatMoney(told.anchorAmount, draft.currency)} />
                )}
                <div className="answer-foot">
                  <button type="button" className="btn btn-quiet" onClick={speak}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10z" /><path d="M16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11" /></svg>
                    Hear it
                  </button>
                  <ul className="trail" aria-label="How this answer was made">
                    <li><Dot kind={readSource === 'cloud' ? 'cloud' : readSource === 'device' ? 'device' : 'hand'} />
                      Numbers {readSource === 'hand' ? 'typed by you' : readSource === 'device' ? 'read on this device' : 'read in the cloud'}</li>
                    <li><Dot kind="code" />Sums done by plain code</li>
                  </ul>
                </div>
              </>
            ) : (
              <div className="empty">
                <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="26" width="48" height="12" rx="3" /><path d="M8 32h30" /></svg>
                <p className="empty-title">Nothing to show yet</p>
                <p aria-live="polite">{outcome.need ?? 'Fill in the boxes, or tap one of the examples.'}</p>
              </div>
            )}
          </section>
        </div>

        <div className="below">
          <section className="panel" aria-labelledby="yard-h">
            <div className="panel-head">
              <h2 id="yard-h">Your yardsticks</h2>
              <span className="muted">Amounts you already have a feel for, in {draft.currency}. These are examples: change them to yours.</span>
            </div>
            <div className="yards">
              {anchors.map((a, i) => (
                <label key={a.id} className="yard-field">
                  <span>{capitalise(a.label)} costs</span>
                  <input inputMode="decimal" placeholder="0"
                    value={anchorText[a.id] ?? (a.amount ? String(a.amount / 100) : '')}
                    onChange={(e) => setAnchorAmount(i, e.target.value)} />
                </label>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="where-h">
            <div className="panel-head">
              <h2 id="where-h">Where does this run?</h2>
              <span className="muted">The same table the code uses to decide.</span>
            </div>
            <table className="routes">
              <thead><tr><th scope="col">Job</th><th scope="col">Where</th><th scope="col">Why</th></tr></thead>
              <tbody>
                {Object.values(ROUTES).map((r) => (
                  <tr key={r.id}><th scope="row">{r.job}</th><td><Dot kind={r.where.startsWith('Cloud') ? 'cloud' : 'device'} />{r.where}</td><td>{r.why}</td></tr>
                ))}
                {NO_MODEL_JOBS.map((r) => (
                  <tr key={r.job}><th scope="row">{r.job}</th><td><Dot kind="code" />{r.where}</td><td>{r.why}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </main>

      <footer className="foot">
        NumberLens is an aid, not advice. Check important amounts with someone you trust. Open source under Apache 2.0.
      </footer>
    </div>
  )
}

function Dot({ kind }: { kind: 'device' | 'cloud' | 'code' | 'hand' }) {
  return <span className={`dot dot-${kind}`} aria-hidden="true" />
}

function DevicePill({ device }: { device: DeviceStatus }) {
  const text: Record<DeviceStatus, string> = {
    available: 'On-device reader ready',
    downloadable: 'On-device reader available',
    downloading: 'On-device reader downloading',
    unavailable: 'No on-device reader here',
  }
  return <span className={`pill pill-${device}`}><Dot kind={device === 'available' ? 'device' : 'hand'} />{text[device]}</span>
}

function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
