import { formatClock, formatMoney, type AnchorMatch } from '../engine/engine'
import type { Answer } from '../lib/draft'

/**
 * Number pictures. Each one shows a quantity as a length, an area or an
 * angle, so the answer can be seen without reading a single digit. Digits
 * appear only as labels next to the shape they belong to.
 */

export function Picture({ answer, currency }: { answer: Answer; currency: string }) {
  switch (answer.kind) {
    case 'discount': return <DiscountBar answer={answer} currency={currency} />
    case 'compare': return answer.r.comparable ? <CompareBars answer={answer} currency={currency} /> : null
    case 'total': return <TotalBar answer={answer} currency={currency} />
    case 'time': return <Clock answer={answer} />
  }
}

function DiscountBar({ answer, currency }: { answer: Extract<Answer, { kind: 'discount' }>; currency: string }) {
  const { r } = answer
  const pay = Math.max(r.payShare * 100, 0)
  return (
    <figure className="pic" aria-label={`A bar showing the full price. The part you pay is ${Math.round(pay)} percent of it.`}>
      <div className="pic-caption">The whole bar is the full price, {formatMoney(r.price, currency)}</div>
      <div className="bar">
        <div className="seg seg-solid" style={{ width: `${pay}%` }} />
        <div className="seg seg-ghost" style={{ width: `${100 - pay}%` }} />
      </div>
      <div className="bar-legend">
        <div style={{ width: `${Math.max(pay, 22)}%` }}>
          <span className="swatch swatch-solid" />You pay
          <strong>{formatMoney(r.pay, currency)}</strong>
        </div>
        <div className="legend-right">
          <span className="swatch swatch-ghost" />You save
          <strong>{formatMoney(r.save, currency)}</strong>
        </div>
      </div>
    </figure>
  )
}

function CompareBars({ answer, currency }: { answer: Extract<Answer, { kind: 'compare' }>; currency: string }) {
  const { a, b, r } = answer
  const max = Math.max(r.perShared[0], r.perShared[1]) || 1
  const rows = [
    { o: a, v: r.perShared[0], win: r.cheaper === 'a' },
    { o: b, v: r.perShared[1], win: r.cheaper === 'b' },
  ]
  return (
    <figure className="pic" aria-label={`Two bars comparing the price of ${r.sharedLabel} of each. Shorter is cheaper.`}>
      <div className="pic-caption">Price for the same amount ({r.sharedLabel}). Shorter is cheaper.</div>
      <div className="rows">
        {rows.map(({ o, v, win }, i) => (
          <div className="row" key={i}>
            <div className="row-label">
              {o.label}
              {win && <span className="tag">cheaper</span>}
            </div>
            <div className="bar bar-open">
              <div className={`seg ${win ? 'seg-solid' : 'seg-warn'}`} style={{ width: `${(v / max) * 100}%` }} />
            </div>
            <div className="row-value">{formatMoney(Math.round(v), currency)}</div>
          </div>
        ))}
      </div>
    </figure>
  )
}

function TotalBar({ answer, currency }: { answer: Extract<Answer, { kind: 'total' }>; currency: string }) {
  const { items, r } = answer
  const scale = Math.max(r.total, r.have ?? 0) || 1
  const shown = items.slice(0, 8)
  const restAmount = items.slice(8).reduce((s, i) => s + i.amount, 0)
  return (
    <figure className="pic" aria-label="Two bars: what it costs, and what you have.">
      <div className="rows">
        <div className="row">
          <div className="row-label">It costs</div>
          <div className="bar bar-open">
            {shown.map((it, i) => (
              <div className="seg seg-item" key={i} style={{ width: `${(it.amount / scale) * 100}%` }} title={`${it.label} ${formatMoney(it.amount, currency)}`}>
                <span>{it.label}</span>
              </div>
            ))}
            {restAmount > 0 && (
              <div className="seg seg-item" style={{ width: `${(restAmount / scale) * 100}%` }}><span>more</span></div>
            )}
          </div>
          <div className="row-value">{formatMoney(r.total, currency)}</div>
        </div>
        {r.have !== undefined && (
          <div className="row">
            <div className="row-label">You have</div>
            <div className="bar bar-open">
              <div className={`seg ${r.enough ? 'seg-solid' : 'seg-warn'}`} style={{ width: `${(r.have / scale) * 100}%` }} />
            </div>
            <div className="row-value">{formatMoney(r.have, currency)}</div>
          </div>
        )}
      </div>
      {r.have !== undefined && (
        <div className="pic-caption pic-caption-after">
          {r.enough ? 'Your bar is longer, so you have enough.' : 'Your bar is shorter, so it is not enough yet.'}
        </div>
      )}
    </figure>
  )
}

function Clock({ answer }: { answer: Extract<Answer, { kind: 'time' }> }) {
  const { now, target, r } = answer
  // One circle is one hour, filled the way a kitchen timer runs down.
  // Whole hours are whole circles, so the wait can be counted, not read.
  const hours = Math.floor(r.minutes / 60)
  const rest = r.minutes % 60
  const circles = hours + (rest > 0 ? 1 : 0)
  const tooMany = circles > 8
  const pie = (minutes: number) => {
    if (minutes >= 60) return <circle cx="24" cy="24" r="20" className="pie-fill" />
    const t = (minutes / 60) * 2 * Math.PI
    const x = 24 + 20 * Math.sin(t)
    const y = 24 - 20 * Math.cos(t)
    return <path d={`M24 24 L24 4 A20 20 0 ${minutes > 30 ? 1 : 0} 1 ${x} ${y} Z`} className="pie-fill" />
  }
  return (
    <figure className="pic" aria-label={`The wait from ${formatClock(now)} to ${formatClock(target)}, drawn as one circle for each hour.`}>
      <div className="pic-caption">One full circle is one hour.</div>
      {tooMany ? (
        <p className="pic-plain">{hours} hours is a long wait. That is more than {Math.floor(hours / 24) > 0 ? 'a day' : 'half a day'}.</p>
      ) : (
        <div className="pies">
          {Array.from({ length: circles }, (_, i) => {
            const minutes = i < hours ? 60 : rest
            return (
              <div className="pie" key={i}>
                <svg viewBox="0 0 48 48" aria-hidden="true">
                  <circle cx="24" cy="24" r="20" className="pie-face" />
                  {pie(minutes)}
                </svg>
                <span>{minutes === 60 ? '1 hour' : `${minutes} min`}</span>
              </div>
            )
          })}
        </div>
      )}
      <div className="span">
        <div><span className="span-k">Now</span><strong>{formatClock(now)}</strong></div>
        <div className="span-line" aria-hidden="true" />
        <div className="span-end"><span className="span-k">{r.tomorrow ? 'Tomorrow' : 'Then'}</span><strong>{formatClock(target)}</strong></div>
      </div>
    </figure>
  )
}

/** "About 2 and a half hours of your work", drawn as two and a half blocks. */
export function Yardstick({ match, amount }: { match: AnchorMatch; amount: string }) {
  const n = match.friendly
  const whole = Math.floor(n)
  const part = n - whole
  const tooMany = n > 12
  return (
    <div className="yard">
      <div className="yard-text">
        <span className="yard-amount">{amount}</span> is {match.phrase}
      </div>
      {!tooMany && (
        <div className="yard-blocks" aria-hidden="true">
          {Array.from({ length: whole }, (_, i) => <span className="block" key={i} />)}
          {part > 0 && <span className="block block-part" style={{ ['--part' as string]: `${part * 100}%` }} />}
        </div>
      )}
    </div>
  )
}
