import { formatClock, formatDuration, formatMoney, type AnchorMatch, type Piece, type Ymd } from '../engine/engine'
import type { ReactNode } from 'react'
import type { Answer } from '../lib/draft'

/**
 * Number pictures. Each answer is drawn as something that can be counted or
 * compared by eye: tiles, packs, notes and coins, blocks of time, a calendar.
 * Digits appear only as labels on the thing they belong to.
 *
 * Every figure carries the full answer as its accessible name, and its
 * insides are hidden from screen readers, so nobody gets "tile, tile, 28".
 * Meaning never rests on colour alone: what is gone is striped, and a
 * warning has a word next to it.
 */

type Money = (cents: number) => string

export function Picture({ answer, currency, spoken, onToggleItem, sharing }: { answer: Answer; currency: string; spoken: string; onToggleItem: (index: number) => void; /** the controls for sharing a bill, placed under the cost bars */ sharing?: ReactNode }) {
  const m: Money = (c) => formatMoney(c, currency)
  switch (answer.kind) {
    case 'discount': return <Tiles answer={answer} m={m} spoken={spoken} />
    case 'compare': return answer.r.comparable ? <Packs answer={answer} m={m} spoken={spoken} /> : null
    case 'total': return <Tray answer={answer} m={m} spoken={spoken} onToggleItem={onToggleItem} controls={sharing} />
    case 'time': return <Wait answer={answer} spoken={spoken} />
    case 'bill': return <Calendar answer={answer} m={m} spoken={spoken} />
  }
}

// ---------- sale price: ten tiles in two fives, some torn off ----------

function Tiles({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'discount' }>; m: Money; spoken: string }) {
  const { r } = answer
  const paid = r.payShare * 10
  return (
    <figure className="pic" role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <p className="pic-caption">Ten tiles, in two fives, make the full price, {m(r.price)}. The striped ones are taken off.</p>
        <div className="tiles">
          {Array.from({ length: 10 }, (_, i) => {
            const kept = Math.min(1, Math.max(0, paid - i))
            // Counting the kept tiles aloud says the running price: 4, 8, 12 ... up to what you pay.
            // Then the striped tiles are counted as what comes off: the saving, growing to its full amount.
            const say = kept > 0 ? m(Math.round((r.price * Math.min(i + 1, paid)) / 10)) : `${m(Math.round((r.price * (i + 1)) / 10) - r.pay)} off`
            return <span className="tile" key={i} data-say={say}><span className="tile-kept" style={{ width: `${kept * 100}%` }} /></span>
          })}
        </div>
        <div className="split">
          <div><span className="key key-go" />You pay<strong>{m(r.pay)}</strong></div>
          <div className="split-end"><span className="key key-gone" />You save<strong>{m(r.save)}</strong></div>
        </div>
      </div>
    </figure>
  )
}

// ---------- which is cheaper: the same amount, built from each pack ----------

function Packs({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'compare' }>; m: Money; spoken: string }) {
  const { a, b, r } = answer
  const sides = [
    { label: a, n: r.packs[0], size: r.sizes[0], cost: r.costForSame[0], win: r.cheaper === 'a' },
    { label: b, n: r.packs[1], size: r.sizes[1], cost: r.costForSame[1], win: r.cheaper === 'b' },
  ]
  return (
    <figure className="pic" role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <p className="pic-caption">Both sides are the same amount: {r.sameLabel}.</p>
        <div className="shelves">
          {sides.map((s, i) => {
            const whole = Math.floor(s.n + 1e-9)
            const part = s.n - whole
            return (
              <div className={`shelf${s.win ? ' shelf-win' : ''}`} key={i}>
                <div className="shelf-name">{s.label}{s.win && <span className="badge">cheaper</span>}</div>
                <div className="packs">
                  {s.n > 6 ? (
                    <><span className="pack" data-say={`${Math.round(s.n * 10) / 10} of the ${s.size} size`}>{s.size}</span><span className="pack-times">× {Math.round(s.n * 10) / 10}</span></>
                  ) : (
                    <>
                      {Array.from({ length: whole }, (_, k) => <span className="pack" key={k} data-say={s.size}>{s.size}</span>)}
                      {part > 0.01 && <span className="pack pack-part" data-say="and part of another" style={{ ['--part' as string]: `${part * 100}%` }}>part</span>}
                    </>
                  )}
                </div>
                <div className="shelf-cost">{m(s.cost)}</div>
              </div>
            )
          })}
        </div>
        {r.cheaper !== 'same' && (
          <p className="saving"><span className="coin coin-lg">{m(r.saving)}</span>stays in your pocket with the cheaper one</p>
        )}
      </div>
    </figure>
  )
}

// ---------- do I have enough: the basket, and the cash to hand over ----------

function Tray({ answer, m, spoken, onToggleItem, controls }: { answer: Extract<Answer, { kind: 'total' }>; m: Money; spoken: string; onToggleItem: (index: number) => void; controls?: ReactNode }) {
  const { items, lines, r, cash, split } = answer
  // With a tip, the bill is the total with the tip on top.
  const bill = split ? split.withTip : r.total
  const sharing = split !== undefined && split.people > 1
  const scale = Math.max(bill, r.have ?? 0) || 1
  // Discount lines (minus amounts) are already taken off the total; only real items are drawn,
  // shrunk to fit so the bar's length is still the true total.
  const bought = items.filter((i) => i.amount > 0)
  const fit = (r.total - r.tax) / (bought.reduce((s, i) => s + i.amount, 0) || 1)
  const shown = bought.slice(0, 7)
  const restAmount = bought.slice(7).reduce((s, i) => s + i.amount, 0)
  return (
    <figure className="pic">
      <div role="img" aria-label={spoken}>
        <div aria-hidden="true" className="lanes">
          <div className="lane">
            <span className="lane-name">It costs</span>
            <div className="lane-bar">
              {shown.map((it, i) => <span className={`chunk chunk-${i % 2}`} key={i} style={{ width: `${((it.amount * fit) / scale) * 100}%` }} />)}
              {restAmount > 0 && <span className="chunk chunk-0" style={{ width: `${((restAmount * fit) / scale) * 100}%` }} />}
              {r.tax > 0 && <span className="chunk chunk-tax" style={{ width: `${(r.tax / scale) * 100}%` }} />}
              {split && split.tip > 0 && <span className="chunk chunk-tip" style={{ width: `${(split.tip / scale) * 100}%` }} />}
            </div>
            <span className="lane-value">{m(bill)}</span>
          </div>
          {sharing && (
            <div className="lane">
              <span className="lane-name">Your part</span>
              <div className="lane-bar"><span className="chunk chunk-go" style={{ width: `${(split.each / scale) * 100}%` }} /></div>
              <span className="lane-value">{m(split.each)}</span>
            </div>
          )}
          {r.have !== undefined && (
            <div className="lane">
              <span className="lane-name">You have</span>
              <div className="lane-bar"><span className={`chunk ${r.enough ? 'chunk-go' : 'chunk-short'}`} style={{ width: `${(r.have / scale) * 100}%` }} /></div>
              <span className="lane-value">{m(r.have)}</span>
            </div>
          )}
        </div>
        {(r.tax > 0 || (split !== undefined && split.tip > 0)) && (
          <p aria-hidden="true" className="pic-caption lanes-note"><span className="key key-added" />The lighter end of the bar is {r.tax > 0 && split?.tip ? 'the tax and the tip' : r.tax > 0 ? 'the tax' : 'the tip'}, added on top.</p>
        )}
        {sharing && split.people <= 12 && (
          <div aria-hidden="true" className="shares">
            <p className="pic-caption">The bill in {split.people} equal parts. Yours is the one marked “You”.</p>
            <div className="groups">
              {/* Four reads as two and two; a row of three with one left over looks like unequal parts. */}
              {inGroups(split.people, split.people === 4 ? 2 : 3).map((group, g) => (
                <div className="group" key={g}>
                  {group.map((i) => (
                    <span className={`part${i === 0 ? ' part-mine' : ''}`} key={i} data-say={`${i === 0 ? 'Your part' : `Person ${i + 1}`}, ${m(split.each)}`}>
                      {i === 0 && <small>You</small>}{m(split.each)}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {controls}
      {/* The basket itself: tap a thing to set it aside and see at once whether the rest fits. */}
      {/* "Put it back" is for a basket at the till. A meal that is being shared has been eaten: there the list
          is only a record of what was on the bill. (A person with dyscalculia who tried this pointed it out.) */}
      <p className="pic-caption basket-hint">
        {sharing ? 'What was on the bill:' : r.have !== undefined ? 'Tap something to put it back and see if the rest fits.' : 'What was added up. Tap something to leave it out.'}
      </p>
      <ul className="basket">
        {sharing && lines.map((l) => (
          <li key={l.index} className="item item-fixed">
            <span className="item-name">{l.label}</span>
            <span className="item-price">{l.amount < 0 ? `−${m(-l.amount)}` : m(l.amount)}</span>
          </li>
        ))}
        {!sharing && lines.map((l) => (
          <li key={l.index}>
            <button type="button" className={`item${l.off ? ' item-off' : ''}`} aria-pressed={!l.off} onClick={() => onToggleItem(l.index)}
              aria-label={`${l.label}, ${m(l.amount)}. ${l.off ? 'Set aside. Tap to put it back in.' : 'In the basket. Tap to set it aside.'}`}>
              <span className="item-name">{l.label}</span>
              <span className="item-price">{l.amount < 0 ? `−${m(-l.amount)}` : m(l.amount)}</span>
              <span className="item-state">{l.off ? 'set aside' : 'in'}</span>
            </button>
          </li>
        ))}
        {r.tax > 0 && <li className="item item-fixed"><span className="item-name">Tax</span><span className="item-price">{m(r.tax)}</span></li>}
      </ul>
      {cash && (
        <div className="wallet" aria-hidden="true">
          <div>
            <p className="pic-caption">One way to pay in cash. Hand over:</p>
            <Pieces pieces={cash.give} m={m} />
          </div>
          <div>
            <p className="pic-caption">{cash.back.length ? `You should get back about ${m(cash.backTotal)}:` : 'That is the exact amount. Nothing comes back.'}</p>
            <Pieces pieces={cash.back} m={m} />
          </div>
        </div>
      )}
    </figure>
  )
}

function Pieces({ pieces, m }: { pieces: Piece[]; m: Money }) {
  const shown = pieces.slice(0, 10)
  return (
    <div className="pieces">
      {shown.map((p, i) => <span key={i} className={p.note ? 'note' : 'coin'} data-say={m(p.value)}>{m(p.value)}</span>)}
      {pieces.length > shown.length && <span className="pieces-more" data-say={`and ${pieces.length - shown.length} more`}>and {pieces.length - shown.length} more</span>}
    </div>
  )
}

// ---------- how long until: stops in words, and blocks of time to count ----------
//
// Not a clock face. Reading a clock is the difficulty adults with dyscalculia name most often,
// so the wait is drawn as blocks in a row: the time that is yours is solid, and the time spent
// getting there is striped. Nothing here counts down: there is no timer and no time pressure.

/** Indexes 0..n-1 in rows of `size`, so blocks sit in groups small enough to take in at a glance. */
function inGroups(n: number, size: number): number[][] {
  return Array.from({ length: Math.ceil(n / size) }, (_, g) => Array.from({ length: Math.min(size, n - g * size) }, (_, k) => g * size + k))
}

function Wait({ answer, spoken }: { answer: Extract<Answer, { kind: 'time' }>; spoken: string }) {
  const { now, target, r, travel, leave, label } = answer
  // Each time is introduced by a whole phrase ("The bus is at"), not a bare word like "Then": someone who
  // tried it had to look back up the screen to remember what happened "then".
  const name = label ? label.charAt(0).toUpperCase() + label.slice(1) : 'It'
  // When the time has just gone by, draw how long ago, not the wait until it comes round again.
  const missed = r.missedBy !== undefined
  const span = missed ? r.missedBy! : r.minutes
  const going = missed ? 0 : Math.min(travel, span)
  const free = span - going
  const late = !missed && travel > span
  // Short waits are counted in fives, longer ones in quarter hours, long ones in hours.
  const unit = span < 60 ? 5 : span <= 180 ? 15 : 60
  const cells = Array.from({ length: Math.ceil(span / unit) }, (_, i) => {
    const start = i * unit
    const end = Math.min(start + unit, span)
    const mine = Math.max(0, Math.min(end, free) - start)
    return { end, mine: mine / unit, going: (end - start - mine) / unit }
  })
  // Counted aloud as a running total. Where the time that is yours runs out, the count says so:
  // "1 hour 5 minutes, time to leave", then carries on through the time spent getting there.
  const sayBlock = (i: number) => {
    const start = i * unit
    const { end } = cells[i]
    if (going > 0 && !late && free === 0) return i === 0 ? `Leave now. Getting there, ${formatDuration(end)}` : formatDuration(end)
    if (going === 0 || late || free <= start || free > end) return formatDuration(end)
    return free === end ? `${formatDuration(end)}, time to leave` : `${formatDuration(free)}, time to leave. Then ${formatDuration(end)}`
  }
  const caption = unit === 5 ? 'Each block is 5 minutes. Three blocks are a quarter of an hour.'
    : unit === 15 ? 'Each block is 15 minutes. Four blocks are one hour.' : 'Each block is one hour.'
  return (
    <figure className={`pic${missed || late ? ' pic-warn' : ''}`} role="img" aria-label={spoken}>
      <div aria-hidden="true">
        <ol className="stops">
          <li><span>{missed ? `${name} was at` : 'It is now'}</span><strong>{formatClock(missed ? target : now)}</strong></li>
          {leave !== undefined && !missed && <li className="stop-go"><span>Leave by</span><strong>{formatClock(leave)}</strong></li>}
          <li><span>{missed ? 'It is now' : `${name} is ${r.tomorrow && target !== 0 ? 'tomorrow ' : ''}at`}</span><strong>{formatClock(missed ? now : target)}</strong></li>
        </ol>
        {span > 0 && span <= 720 && (
          <>
            <p className="pic-caption">{caption}</p>
            <div className="groups">
              {inGroups(cells.length, unit === 15 ? 4 : 3).map((group, g) => (
                <div className="group" key={g}>
                  {group.map((i) => (
                    <span className={`block block-${unit}`} key={i} data-say={sayBlock(i)}>
                      {cells[i].mine > 0 && <span className="block-mine" style={{ width: `${cells[i].mine * 100}%` }} />}
                      {cells[i].going > 0 && <span className="block-going" style={{ width: `${cells[i].going * 100}%` }} />}
                    </span>
                  ))}
                </div>
              ))}
            </div>
            {late && <p className="pic-caption wait-late">Getting there takes longer than the time that is left.</p>}
            {going > 0 && !late && (
              <div className="split split-time">
                <div><span className="key key-go" />Before you leave<strong>{formatDuration(free)}</strong></div>
                <div className="split-end"><span className="key key-gone" />Getting there<strong>{formatDuration(going)}</strong></div>
              </div>
            )}
          </>
        )}
        {span > 720 && <p className="pic-plain">{Math.floor(span / 60)} hours is a long wait: more than half a day.</p>}
      </div>
    </figure>
  )
}

// ---------- a bill to pay: a calendar from today to the due day ----------

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAY = 86_400_000

function Calendar({ answer, m, spoken }: { answer: Extract<Answer, { kind: 'bill' }>; m: Money; spoken: string }) {
  const { days, due, amount, usual } = answer
  const late = days < 0
  const utc = (d: Ymd) => Date.UTC(d.y, d.m - 1, d.d)
  const dueT = utc(due)
  const todayT = dueT - days * DAY
  const first = Math.min(todayT, dueT)
  const last = Math.max(todayT, dueT)
  // Start on the Monday of the first week and end on the Sunday of the last, so the week rhythm shows.
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY
  const cells = (Math.floor((last - start) / DAY / 7) + 1) * 7
  const fits = Math.abs(days) <= 41
  return (
    <figure className={`pic${late ? ' pic-warn' : ''}`} role="img" aria-label={spoken}>
      <div aria-hidden="true">
        {fits ? (
          <>
            <p className="pic-caption">{late ? 'Each filled day is a day it is late.' : days === 0 ? 'It is due today.' : 'Each filled day is a day you have left.'}</p>
            <div className="cal">
              {WEEKDAYS.map((w) => <span className="cal-head" key={w}>{w}</span>)}
              {Array.from({ length: cells }, (_, i) => {
                const t = start + i * DAY
                const isToday = t === todayT, isDue = t === dueT
                const cls = [
                  'cal-day', t < first || t > last ? 'cal-out' : '', (t > first && t < last) || (isToday && !isDue) ? 'cal-in' : '',
                  isDue ? 'cal-due' : '', isToday ? 'cal-today' : '', i % 7 >= 5 ? 'cal-weekend' : '',
                ].filter(Boolean).join(' ')
                // Counted aloud: each day from today up to the day before it is due, then "due".
                const nth = Math.round((t - first) / DAY) + 1
                // Days left are counted 1, 2, 3 up to the due day. Days late are counted from the day after it was due.
                const say = late
                  ? (isDue ? 'due' : t > first && t <= last ? String(nth - 1) : undefined)
                  : (isDue && !isToday ? 'due' : t >= first && t < last ? String(nth) : undefined)
                return (
                  <span className={cls} key={i} data-say={say}>
                    <b>{new Date(t).getUTCDate()}</b>
                    {isDue && isToday ? <i>due today</i> : isDue ? <i>due</i> : isToday ? <i>today</i> : null}
                  </span>
                )
              })}
            </div>
          </>
        ) : (
          <p className="pic-plain">{late ? 'It is more than six weeks late.' : 'It is more than six weeks away.'}</p>
        )}
        {usual !== undefined && <Thermometer amount={amount} usual={usual} m={m} />}
      </div>
    </figure>
  )
}

/** This bill against the usual one: a track with a mark where "usual" is. */
function Thermometer({ amount, usual, m }: { amount: number; usual: number; m: Money }) {
  const max = Math.max(amount, usual) * 1.08
  const over = amount > usual * 1.05
  return (
    <div className="thermo">
      <p className="pic-caption">This bill against what you usually pay.</p>
      <div className="thermo-track">
        <span className="thermo-fill" style={{ width: `${(Math.min(amount, usual) / max) * 100}%` }} />
        {over && <span className="thermo-over" style={{ left: `${(usual / max) * 100}%`, width: `${((amount - usual) / max) * 100}%` }} />}
        <span className="thermo-mark" style={{ left: `${(usual / max) * 100}%` }} />
      </div>
      <div className="thermo-legend">
        <span><span className="key key-mark" />Usual <strong>{m(usual)}</strong></span>
        <span><span className={`key ${over ? 'key-short' : 'key-go'}`} />This bill{over ? ', over' : ''} <strong>{m(amount)}</strong></span>
      </div>
    </div>
  )
}

// ---------- yardsticks: the amount as things the person already knows ----------

const ICONS: Record<string, string> = {
  // a cup
  drink: 'M10 14h20v10a10 10 0 01-20 0zM30 16h3a4 4 0 010 8h-3M14 8c0-2 2-2 2-4M20 8c0-2 2-2 2-4M26 8c0-2 2-2 2-4',
  // a work bag: an hour of work. Not a clock face, which many of the people this is for find hard to read.
  hour: 'M7 14h26v18H7zM15 14v-4h10v4M7 22h26',
  // a shopping bag
  shop: 'M9 14h22l-2 20H11zM15 14v-3a5 5 0 0110 0v3',
}

/** "About 2 and a half hours of your work", drawn as two and a half clocks. */
export function Yardstick({ match, amount, onEdit }: { match: AnchorMatch; amount: string; onEdit: () => void }) {
  const n = match.friendly
  const whole = Math.floor(n)
  const part = n - whole
  const path = ICONS[match.anchor.id] ?? ICONS.shop
  const icon = (share: number, key: number) => (
    <span className="yard-icon" key={key}>
      <svg viewBox="0 0 40 40" className="yard-ghost"><path d={path} /></svg>
      <svg viewBox="0 0 40 40" className="yard-full" style={{ clipPath: `inset(0 ${(1 - share) * 100}% 0 0)` }}><path d={path} /></svg>
    </span>
  )
  return (
    <div className="yard">
      <div className="yard-main">
        <p className="yard-text"><strong>{amount}</strong> is {match.phrase}</p>
        {n <= 12 && (
          <div className="yard-icons" aria-hidden="true">
            {Array.from({ length: whole }, (_, i) => icon(1, i))}
            {part > 0 && icon(part, whole)}
          </div>
        )}
      </div>
      <button type="button" className="text-btn" onClick={onEdit}>Change my yardsticks</button>
    </div>
  )
}
