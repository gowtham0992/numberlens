import { formatClock, formatMoney, type AnchorMatch, type Piece } from '../engine/engine'
import type { Answer } from '../lib/draft'

/**
 * Number pictures. Each one shows a quantity as a length, an area or a
 * count, so the answer can be seen without reading a single digit. Digits
 * appear only as labels next to the shape they belong to.
 *
 * Every figure carries the full answer as its accessible name, and its
 * insides are hidden from screen readers, so nobody gets "bar, bar, 28".
 */

export function Picture({ answer, currency, spoken }: { answer: Answer; currency: string; spoken: string }) {
  const m = (c: number) => formatMoney(c, currency)
  switch (answer.kind) {
    case 'discount': return <DiscountBar answer={answer} m={m} spoken={spoken} />
    case 'compare': return answer.r.comparable ? <CompareBars answer={answer} m={m} spoken={spoken} /> : null
    case 'total': return <TotalBars answer={answer} m={m} spoken={spoken} />
    case 'time': return <HourPies answer={answer} spoken={spoken} />
    case 'bill': return <BillDays answer={answer} m={m} spoken={spoken} />
  }
}

type Money = (cents: number) => string

function DiscountBar({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'discount' }>; m: Money; spoken: string }) {
  const { r } = answer
  const pay = Math.max(r.payShare * 100, 0)
  return (
    <figure className="pic" role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <div className="pic-caption">The whole bar is the full price, {m(r.price)}</div>
        <div className="bar">
          <div className="seg seg-solid" style={{ width: `${pay}%` }} />
          <div className="seg seg-ghost" style={{ width: `${100 - pay}%` }} />
        </div>
        <div className="bar-legend">
          <div><span className="swatch swatch-solid" />You pay<strong>{m(r.pay)}</strong></div>
          <div className="legend-right"><span className="swatch swatch-ghost" />You save<strong>{m(r.save)}</strong></div>
        </div>
      </div>
    </figure>
  )
}

function CompareBars({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'compare' }>; m: Money; spoken: string }) {
  const { a, b, r } = answer
  const max = Math.max(...r.costForSame) || 1
  const rows = [
    { label: a, v: r.costForSame[0], win: r.cheaper === 'a' },
    { label: b, v: r.costForSame[1], win: r.cheaper === 'b' },
  ]
  return (
    <figure className="pic" role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <div className="pic-caption">What it costs to get {r.sameLabel} each way. The shorter bar is cheaper.</div>
        <div className="rows">
          {rows.map(({ label, v, win }, i) => (
            <div className="row" key={i}>
              <div className="row-label">{label}{win && <span className="tag">cheaper</span>}</div>
              <div className="bar bar-open">
                <div className={`seg ${r.cheaper === 'same' || win ? 'seg-solid' : 'seg-warn'}`} style={{ width: `${(v / max) * 100}%` }} />
              </div>
              <div className="row-value">{m(v)}</div>
            </div>
          ))}
        </div>
      </div>
    </figure>
  )
}

function TotalBars({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'total' }>; m: Money; spoken: string }) {
  const { items, r, cash } = answer
  const scale = Math.max(r.total, r.have ?? 0) || 1
  // Discount lines (minus amounts) are already taken off the total; only real items are drawn as blocks,
  // shrunk to fit so the bar's length is still the true total.
  const bought = items.filter((i) => i.amount > 0)
  const fit = (r.total - r.tax) / (bought.reduce((s, i) => s + i.amount, 0) || 1)
  const shown = bought.slice(0, 8)
  const restAmount = bought.slice(8).reduce((s, i) => s + i.amount, 0)
  return (
    <figure className="pic" role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <div className="rows">
          <div className="row">
            <div className="row-label">It costs</div>
            <div className="bar bar-open">
              {shown.map((it, i) => (
                <div className="seg seg-item" key={i} style={{ width: `${((it.amount * fit) / scale) * 100}%` }}><span>{it.label}</span></div>
              ))}
              {restAmount > 0 && <div className="seg seg-item" style={{ width: `${((restAmount * fit) / scale) * 100}%` }}><span>more</span></div>}
              {r.tax > 0 && <div className="seg seg-item seg-tax" style={{ width: `${(r.tax / scale) * 100}%` }}><span>tax</span></div>}
            </div>
            <div className="row-value">{m(r.total)}</div>
          </div>
          {r.have !== undefined && (
            <div className="row">
              <div className="row-label">You have</div>
              <div className="bar bar-open">
                <div className={`seg ${r.enough ? 'seg-solid' : 'seg-warn'}`} style={{ width: `${(r.have / scale) * 100}%` }} />
              </div>
              <div className="row-value">{m(r.have)}</div>
            </div>
          )}
        </div>
        {r.have !== undefined && (
          <div className="pic-caption pic-caption-after">
            {r.enough ? 'Your bar is at least as long, so you have enough.' : 'Your bar is shorter, so it is not enough yet.'}
          </div>
        )}
        {cash && (
          <div className="cash">
            <div className="cash-col">
              <div className="pic-caption">One way to pay in cash: hand over</div>
              <Pieces pieces={cash.give} m={m} />
            </div>
            {cash.back.length > 0 && (
              <div className="cash-col">
                <div className="pic-caption">You should get back about {m(cash.backTotal)}</div>
                <Pieces pieces={cash.back} m={m} />
              </div>
            )}
          </div>
        )}
      </div>
    </figure>
  )
}

function Pieces({ pieces, m }: { pieces: Piece[]; m: Money }) {
  const shown = pieces.slice(0, 12)
  return (
    <div className="pieces">
      {shown.map((p, i) => <span key={i} className={p.note ? 'note' : 'coin'}>{m(p.value)}</span>)}
      {pieces.length > shown.length && <span className="pieces-more">and {pieces.length - shown.length} more</span>}
    </div>
  )
}

function HourPies({ answer, spoken }: { answer: Extract<Answer, { kind: 'time' }>; spoken: string }) {
  const { now, target, r } = answer
  // When the time has just gone by, draw how long ago, not the wait until tomorrow.
  const missed = r.missedBy !== undefined
  const span = missed ? r.missedBy! : r.minutes
  // One circle is one hour, filled the way a kitchen timer runs down.
  // Whole hours are whole circles, so the wait can be counted, not read.
  const hours = Math.floor(span / 60)
  const rest = span % 60
  const circles = hours + (rest > 0 ? 1 : 0)
  const pie = (minutes: number) => {
    if (minutes >= 60) return <circle cx="24" cy="24" r="20" className="pie-fill" />
    const t = (minutes / 60) * 2 * Math.PI
    return <path d={`M24 24 L24 4 A20 20 0 ${minutes > 30 ? 1 : 0} 1 ${24 + 20 * Math.sin(t)} ${24 - 20 * Math.cos(t)} Z`} className="pie-fill" />
  }
  return (
    <figure className={`pic${missed ? ' pic-warn' : ''}`} role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <div className="pic-caption">One full circle is one hour.{missed ? ' This is how long ago it was.' : ''}</div>
        {circles > 8 ? (
          <p className="pic-plain">{hours} hours is a long wait: more than {hours >= 24 ? 'a day' : 'half a day'}.</p>
        ) : (
          <div className="pies">
            {Array.from({ length: circles }, (_, i) => {
              const minutes = i < hours ? 60 : rest
              return (
                <div className="pie" key={i}>
                  <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20" className="pie-face" />{pie(minutes)}</svg>
                  <span>{minutes === 60 ? '1 hour' : `${minutes} min`}</span>
                </div>
              )
            })}
          </div>
        )}
        <div className="span">
          <div><span className="span-k">{missed ? 'It was at' : 'Now'}</span><strong>{formatClock(missed ? target : now)}</strong></div>
          <div className="span-line" />
          <div className="span-end"><span className="span-k">{missed ? 'Now' : r.tomorrow ? 'Tomorrow' : 'Then'}</span><strong>{formatClock(missed ? now : target)}</strong></div>
        </div>
      </div>
    </figure>
  )
}

function BillDays({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'bill' }>; m: Money; spoken: string }) {
  const { days, amount, usual } = answer
  const late = days < 0
  const count = Math.abs(days)
  const max = usual !== undefined ? Math.max(amount, usual) : 0
  return (
    <figure className={`pic${late ? ' pic-warn' : ''}`} role="img" aria-label={spoken}>
      <div aria-hidden="true">
        {count === 0 ? (
          <p className="pic-plain">It is due today.</p>
        ) : count > 42 ? (
          <p className="pic-plain">{late ? 'It is more than six weeks late.' : 'It is more than six weeks away.'}</p>
        ) : (
          <>
            <div className="pic-caption">
              {late ? 'One square is one day it is late. ' : 'One square is one day you have left. '}A row is a week.
            </div>
            <div className={`days${late ? ' days-late' : ''}`}>
              {Array.from({ length: count }, (_, i) => <span key={i} className="day" />)}
              <span className="day day-due">{late ? 'now' : 'due'}</span>
            </div>
          </>
        )}
        {usual !== undefined && (
          <div className="rows rows-usual">
            <div className="row">
              <div className="row-label">This bill</div>
              <div className="bar bar-open"><div className={`seg ${amount > usual * 1.05 ? 'seg-warn' : 'seg-solid'}`} style={{ width: `${(amount / max) * 100}%` }} /></div>
              <div className="row-value">{m(amount)}</div>
            </div>
            <div className="row">
              <div className="row-label">Usual</div>
              <div className="bar bar-open"><div className="seg seg-ink" style={{ width: `${(usual / max) * 100}%` }} /></div>
              <div className="row-value">{m(usual)}</div>
            </div>
          </div>
        )}
      </div>
    </figure>
  )
}

/** "About 2 and a half hours of your work", drawn as two and a half blocks. */
export function Yardstick({ match, amount }: { match: AnchorMatch; amount: string }) {
  const n = match.friendly
  const whole = Math.floor(n)
  const part = n - whole
  return (
    <div className="yard">
      <p className="yard-text"><span className="yard-amount">{amount}</span> is {match.phrase}</p>
      {n <= 12 && (
        <div className="yard-blocks" aria-hidden="true">
          {Array.from({ length: whole }, (_, i) => <span className="block" key={i} />)}
          {part > 0 && <span className="block block-part" style={{ ['--part' as string]: `${part * 100}%` }} />}
        </div>
      )}
    </div>
  )
}
