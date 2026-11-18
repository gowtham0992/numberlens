import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { toReading } from '../src/engine/interpret'
import { CASES } from '../src/eval/cases'

/**
 * Scores the raw model outputs recorded on a real phone (eval-results/) with
 * exactly the same checks the app and the browser evaluation use.
 *
 * Each result is one of:
 *   right    - every checked figure is exactly right
 *   declined - the app showed no answer, or flagged the read as unsure
 *   wrong    - the app would have shown an answer that is not right
 */
const FILE = 'eval-results/pixel-11-pro-on-device.json'
const TODAY = { y: 2026, m: 11, d: 17 }

interface Row { run: number; photo: string; served: string; raw: string }

describe.skipIf(!existsSync(FILE))('on-device results recorded on a Pixel 11 Pro', () => {
  it('scores every recorded read', () => {
    const data = JSON.parse(readFileSync(FILE, 'utf8')) as { results: Row[] }
    const byPhoto = new Map<string, Row[]>()
    for (const r of data.results) byPhoto.set(r.photo, [...(byPhoto.get(r.photo) ?? []), r])

    const tally: Record<string, { right: number; declined: number; wrong: number }> = {}
    const lines: string[] = []
    for (const c of CASES) {
      if (!('image' in c.input)) continue
      const photo = c.input.image.split('/').pop()!.replace(/\?.*$/, '')
      const group = c.id[0] === 'P' ? 'synthetic' : c.id[0] === 'R' ? 'development' : 'blind'
      tally[group] ??= { right: 0, declined: 0, wrong: 0 }
      const marks = (byPhoto.get(photo) ?? []).map((row) => {
        if (row.served !== 'device') { tally[group].declined++; return 'declined (no read)' }
        const reading = toReading(row.raw, TODAY, 'photo')
        const wrong = c.check(reading)
        if (wrong.length === 0) { tally[group].right++; return 'right' }
        if (reading === null || reading.unsure.length > 0) { tally[group].declined++; return 'declined' }
        tally[group].wrong++
        return `WRONG (${wrong.join('; ')})`
      })
      lines.push(`${c.id.padEnd(58)} ${marks.join(' | ')}`)
    }
    console.log(['', ...lines, '', JSON.stringify(tally)].join('\n'))
    expect(Object.keys(tally).length).toBeGreaterThan(0)
  })
})
