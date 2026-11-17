import { useEffect, useMemo, useRef, useState } from 'react'
import { firebaseConfigured } from './ai/firebase'
import {
  DeviceModelMissing, deviceModelStatus, downloadDeviceModel, type DeviceStatus, type Source,
} from './ai/models'
import { readPhotoInCloud, readPhotoOnDevice, readText } from './ai/read'
import { NO_MODEL_JOBS, ROUTES } from './ai/routes'
import { Picture, Yardstick } from './components/Pictures'
import { Editor } from './components/Editor'
import { formatMoney, parseMoney, type Anchor, type Situation } from './engine/engine'
import {
  applySituation, emptyDraft, EXAMPLES, loadAnchors, saveAnchors, tell, type Draft, type Kind,
} from './lib/draft'

const KIND_LABELS: Record<Kind, string> = {
  discount: 'Sale price',
  compare: 'Which is cheaper',
  total: 'Do I have enough',
  time: 'How long until',
}

type ReadState =
  | { s: 'idle' }
  | { s: 'reading'; what: string }
  | { s: 'consent'; photo: Blob }
  | { s: 'failed'; message: string }

export default function App() {
  const [kind, setKind] = useState<Kind>('discount')
  const [draft, setDraft] = useState<Draft>(() => EXAMPLES[0].fill(emptyDraft()))
  const [anchors, setAnchors] = useState<Anchor[]>(loadAnchors)
  const [read, setRead] = useState<ReadState>({ s: 'idle' })
  const [readSource, setReadSource] = useState<Source | 'hand'>('hand')
  const [device, setDevice] = useState<DeviceStatus>('unavailable')
  const [download, setDownload] = useState<number | null>(null)
  const [pasted, setPasted] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => { void deviceModelStatus().then(setDevice) }, [])
  useEffect(() => saveAnchors(anchors), [anchors])

  const told = useMemo(() => tell(kind, draft, anchors), [kind, draft, anchors])
  function edit(next: Draft) {
    setDraft(next)
    setReadSource('hand')
  }

  function finishRead(result: { situation: Situation | null; source: Source }) {
    if (!result.situation) {
      setRead({ s: 'failed', message: 'I could not find numbers I trust in that. Try a closer, sharper photo, or type them in below.' })
      return
    }
    setDraft((d) => applySituation(d, result.situation!))
    setKind(result.situation.kind)
    setReadSource(result.source)
    setRead({ s: 'idle' })
  }

  async function onPhoto(photo: Blob) {
    setRead({ s: 'reading', what: 'Reading the photo on this device' })
    try {
      finishRead(await readPhotoOnDevice(photo))
    } catch (e) {
      if (e instanceof DeviceModelMissing) setRead({ s: 'consent', photo })
      else setRead({ s: 'failed', message: 'Reading the photo did not work this time. You can try again or type the numbers in.' })
    }
  }

  async function onConsent(photo: Blob) {
    setRead({ s: 'reading', what: 'Reading the photo in the cloud' })
    try {
      finishRead(await readPhotoInCloud(photo))
    } catch {
      setRead({ s: 'failed', message: 'The cloud could not be reached. Check your connection, or type the numbers in.' })
    }
  }

  async function onPaste() {
    if (!pasted.trim()) return
    setRead({ s: 'reading', what: 'Reading your text' })
    try {
      finishRead(await readText(pasted))
    } catch {
      setRead({ s: 'failed', message: 'Reading the text did not work this time. You can type the numbers in below.' })
    }
  }

  async function onDownload() {
    setDownload(0)
    try {
      await downloadDeviceModel(setDownload)
      setDevice(await deviceModelStatus())
    } finally {
      setDownload(null)
    }
  }

  function speak() {
    if (!told || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(`${told.headline}. ${told.detail}`))
  }

  const busy = read.s === 'reading'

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
        <p>Show NumberLens a price tag, a receipt or a timetable. It reads the numbers, does the sums in plain code, and turns the answer into a picture.</p>
      </section>

      <main className="work">
        <div className="left">
          <section className="panel" aria-labelledby="show-h">
            <h2 id="show-h">Show me</h2>

            <div className="capture">
              <input
                ref={fileInput} type="file" accept="image/*" capture="environment" hidden
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPhoto(f); e.target.value = '' }}
              />
              <button className="btn btn-primary" disabled={!firebaseConfigured || busy} onClick={() => fileInput.current?.click()}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                Take or choose a photo
              </button>
              <div className="paste">
                <label htmlFor="paste">or paste some text</label>
                <div className="paste-row">
                  <input id="paste" value={pasted} onChange={(e) => setPasted(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void onPaste()}
                    placeholder="Jacket was $40, now 30% off" disabled={!firebaseConfigured || busy} />
                  <button className="btn" disabled={!firebaseConfigured || busy || !pasted.trim()} onClick={() => void onPaste()}>Read</button>
                </div>
              </div>
            </div>

            {!firebaseConfigured && (
              <p className="note">Reading photos and text is switched off until this copy is connected to Firebase. Everything below works by typing.</p>
            )}
            {firebaseConfigured && device === 'downloadable' && download === null && (
              <p className="note">
                This browser can read photos without sending them anywhere, after a one-time download.{' '}
                <button className="link" onClick={() => void onDownload()}>Get the on-device reader</button>
              </p>
            )}
            {download !== null && (
              <div className="note" role="status">
                Getting the on-device reader. {Math.round(download * 100)} out of 100 done.
                <div className="bar bar-thin"><div className="seg seg-solid" style={{ width: `${download * 100}%` }} /></div>
              </div>
            )}

            {read.s === 'reading' && <p className="status" role="status"><span className="pulse" />{read.what}…</p>}
            {read.s === 'failed' && <p className="status status-warn" role="alert">{read.message}</p>}
            {read.s === 'consent' && (
              <div className="consent" role="alertdialog" aria-labelledby="consent-h">
                <h3 id="consent-h">This device can’t read photos by itself</h3>
                <p>NumberLens can send this one photo to Google’s cloud to be read. It is not stored by NumberLens. Photos of private papers are safer typed in.</p>
                <div className="consent-actions">
                  <button className="btn btn-primary" onClick={() => void onConsent(read.photo)}>Send this photo</button>
                  <button className="btn" onClick={() => setRead({ s: 'idle' })}>No, I’ll type it</button>
                </div>
              </div>
            )}

            <div className="examples">
              <span className="examples-label">Or try one</span>
              {EXAMPLES.map((ex) => (
                <button key={ex.kind} className="chip" onClick={() => { setKind(ex.kind); edit(ex.fill(draft)) }}>
                  <strong>{ex.title}</strong>
                  <span>{ex.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="read-h">
            <div className="panel-head">
              <h2 id="read-h">What I read</h2>
              <span className="muted">Fix anything that looks wrong.</span>
            </div>
            <div className="tabs" role="tablist" aria-label="Kind of question">
              {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
                <button key={k} role="tab" aria-selected={kind === k} className="tab" onClick={() => setKind(k)}>{KIND_LABELS[k]}</button>
              ))}
            </div>
            <Editor kind={kind} draft={draft} onChange={edit} />
          </section>
        </div>

        <section className="answer" aria-live="polite" aria-labelledby="answer-h">
          <h2 id="answer-h" className="eyebrow">The answer</h2>
          {told ? (
            <>
              <p className="headline">{told.headline}</p>
              <p className="detail">{told.detail}</p>
              <Picture answer={told.answer} currency={draft.currency} />
              {told.anchor && told.anchorAmount !== undefined && (
                <Yardstick match={told.anchor} amount={formatMoney(told.anchorAmount, draft.currency)} />
              )}
              <div className="answer-foot">
                <button className="btn btn-quiet" onClick={speak}>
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
              <p>Fill in the boxes on the left, or tap one of the examples, and the picture appears here.</p>
            </div>
          )}
        </section>
      </main>

      <section className="below">
        <div className="panel">
          <div className="panel-head">
            <h2>Your yardsticks</h2>
            <span className="muted">Amounts you already have a feel for. Prices get compared to these.</span>
          </div>
          <div className="yards">
            {anchors.map((a, i) => (
              <label key={a.id} className="field field-inline">
                <span>{capitalise(a.label)} costs</span>
                <input inputMode="decimal" value={(a.amount / 100).toString()} aria-label={`${a.label} costs`}
                  onChange={(e) => {
                    const cents = parseMoney(e.target.value) ?? 0
                    setAnchors(anchors.map((x, j) => (j === i ? { ...x, amount: cents } : x)))
                  }} />
              </label>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2>Where does this run?</h2>
            <span className="muted">The same table the code uses to decide.</span>
          </div>
          <table className="routes">
            <thead><tr><th>Job</th><th>Where</th><th>Why</th></tr></thead>
            <tbody>
              {Object.values(ROUTES).map((r) => (
                <tr key={r.id}><td>{r.job}</td><td><Dot kind={r.where.startsWith('Cloud') ? 'cloud' : 'device'} />{r.where}</td><td>{r.why}</td></tr>
              ))}
              {NO_MODEL_JOBS.map((r) => (
                <tr key={r.job}><td>{r.job}</td><td><Dot kind="code" />{r.where}</td><td>{r.why}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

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
