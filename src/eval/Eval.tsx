import { useState } from 'react'
import { getFirebase } from '../ai/firebase'
import { preparePhoto, type Source } from '../ai/models'
import { readForced } from '../ai/read'
import { CASES as ALL_CASES } from './cases'

// ?eval runs everything; ?eval=R runs only the cases whose id starts with R (real photos), and so on.
const asked = new URLSearchParams(location.search).get('eval') ?? ''
const only = /^[TPRB]+$/.test(asked) ? asked : ''
const CASES = ALL_CASES.filter((c) => !only || only.includes(c.id[0]))

/**
 * Evaluation page (open the app with ?eval). Runs every case through the
 * cloud model and the on-device model separately and scores exact matches,
 * so accuracy claims in the README come from a run, not from hope.
 */
interface Row { id: string; where: Source; pass: boolean; wrong: string[]; ms: number; raw: string }

export function Eval() {
  const [rows, setRows] = useState<Row[]>([])
  const [running, setRunning] = useState<string | null>(null)

  async function runAll(where: Source) {
    getFirebase()
    for (const c of CASES) {
      setRunning(`${where}: ${c.id}`)
      const started = performance.now()
      let row: Row
      try {
        const input = 'text' in c.input
          ? { text: c.input.text }
          : { photo: await preparePhoto(await (await fetch(c.input.image)).blob()) }
        const { raw, reading } = await readForced(where, input)
        const wrong = c.check(reading)
        row = { id: c.id, where, pass: wrong.length === 0, wrong, ms: Math.round(performance.now() - started), raw }
      } catch (e) {
        row = { id: c.id, where, pass: false, wrong: [`error: ${(e as Error).message.replace(/^.*generateContent: /, '').slice(0, 140)}`], ms: Math.round(performance.now() - started), raw: '' }
      }
      setRows((r) => [...r.filter((x) => !(x.id === row.id && x.where === where)), row])
      // The free tier allows 15 cloud requests a minute; stay under it.
      if (where === 'cloud') await new Promise((res) => setTimeout(res, 4500))
    }
    setRunning(null)
  }

  const score = (where: Source, prefix: string) => {
    const mine = rows.filter((r) => r.where === where && r.id.startsWith(prefix))
    return mine.length ? `${mine.filter((r) => r.pass).length}/${mine.length}` : '-'
  }
  const median = (where: Source) => {
    const ms = rows.filter((r) => r.where === where).map((r) => r.ms).sort((a, b) => a - b)
    return ms.length ? `${(ms[Math.floor(ms.length / 2)] / 1000).toFixed(1)} s` : '-'
  }
  const summary = {
    cloud: { text: score('cloud', 'T'), synthetic: score('cloud', 'P'), real: score('cloud', 'R'), blind: score('cloud', 'B'), median: median('cloud') },
    device: { text: score('device', 'T'), synthetic: score('device', 'P'), real: score('device', 'R'), blind: score('device', 'B'), median: median('device') },
  }

  return (
    <div className="page">
      <h1 style={{ fontSize: 32, margin: '24px 0 8px' }}>NumberLens evaluation</h1>
      <p className="muted">{CASES.length} cases. A case passes only when every checked figure is exactly right.</p>
      <p style={{ display: 'flex', gap: 12, margin: '16px 0' }}>
        <button className="btn btn-primary" disabled={!!running} onClick={() => void runAll('cloud')}>Run in the cloud</button>
        <button className="btn" disabled={!!running} onClick={() => void runAll('device')}>Run on this device</button>
      </p>
      <p role="status" id="eval-status">{running ? `Running ${running}` : rows.length ? 'Done' : 'Not started'}</p>
      <pre id="eval-summary" className="panel" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(summary)}</pre>
      <table className="routes">
        <thead><tr><th scope="col">Case</th><th scope="col">Path</th><th scope="col">Result</th><th scope="col">Time</th></tr></thead>
        <tbody>
          {[...rows].sort((a, b) => a.id.localeCompare(b.id) || a.where.localeCompare(b.where)).map((r) => (
            <tr key={r.id + r.where}>
              <th scope="row">{r.id}</th><td>{r.where}</td>
              <td title={r.raw}>{r.pass ? 'pass' : `FAIL: ${r.wrong.join('; ')}`}</td><td>{(r.ms / 1000).toFixed(1)} s</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
