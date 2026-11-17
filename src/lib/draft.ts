import {
  bestAnchor, compare, discount, formatClock, formatDuration, formatMoney, parseClock, parseMoney,
  shareWords, timeUntil, total, type Anchor, type AnchorMatch, type CompareResult, type DiscountResult,
  type Situation, type TimeResult, type TotalResult,
} from '../engine/engine'

export type Kind = 'discount' | 'compare' | 'total' | 'time'

/** What the person sees and can correct: plain strings, exactly as typed or read. */
export interface Draft {
  currency: string
  discount: { label: string; price: string; percentOff: string }
  compare: { a: OfferDraft; b: OfferDraft }
  total: { items: { label: string; amount: string }[]; have: string }
  time: { label: string; now: string; target: string }
}
export interface OfferDraft { label: string; price: string; quantity: string; unit: string }

function clockNow(): string {
  const d = new Date()
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function emptyDraft(currency = 'USD'): Draft {
  return {
    currency,
    discount: { label: '', price: '', percentOff: '' },
    compare: {
      a: { label: 'First', price: '', quantity: '', unit: 'g' },
      b: { label: 'Second', price: '', quantity: '', unit: 'g' },
    },
    total: { items: [{ label: '', amount: '' }], have: '' },
    time: { label: '', now: clockNow(), target: '' },
  }
}

export const EXAMPLES: { kind: Kind; title: string; hint: string; fill: (d: Draft) => Draft }[] = [
  {
    kind: 'discount', title: 'A sale tag', hint: 'Jacket, 30% off',
    fill: (d) => ({ ...d, discount: { label: 'Rain jacket', price: '40.00', percentOff: '30' } }),
  },
  {
    kind: 'compare', title: 'Two pack sizes', hint: 'Which rice is cheaper?',
    fill: (d) => ({
      ...d,
      compare: {
        a: { label: 'Small bag', price: '2.50', quantity: '500', unit: 'g' },
        b: { label: 'Big bag', price: '4.20', quantity: '1', unit: 'kg' },
      },
    }),
  },
  {
    kind: 'total', title: 'A shopping basket', hint: 'Is a 10 note enough?',
    fill: (d) => ({
      ...d,
      total: {
        items: [
          { label: 'Milk', amount: '1.89' }, { label: 'Bread', amount: '2.50' },
          { label: 'Eggs', amount: '3.99' },
        ],
        have: '10',
      },
    }),
  },
  {
    kind: 'time', title: 'A departure board', hint: 'Bus leaves at 3:30 pm',
    fill: (d) => ({ ...d, time: { label: 'The bus', now: '14:05', target: '3:30 pm' } }),
  },
]

/** Copy a Situation the model read into the editable draft. */
export function applySituation(d: Draft, s: Situation): Draft {
  const plain = (cents: number) => (cents / 100).toFixed(2)
  switch (s.kind) {
    case 'discount':
      return { ...d, currency: s.currency, discount: { label: s.label, price: plain(s.price), percentOff: String(s.percentOff) } }
    case 'compare': {
      const o = (x: typeof s.a): OfferDraft => ({ label: x.label, price: plain(x.price), quantity: String(x.quantity), unit: x.unit })
      return { ...d, currency: s.currency, compare: { a: o(s.a), b: o(s.b) } }
    }
    case 'total':
      return {
        ...d, currency: s.currency,
        total: { items: s.items.map((i) => ({ label: i.label, amount: plain(i.amount) })), have: d.total.have },
      }
    case 'time':
      return { ...d, time: { label: s.label, now: s.now, target: s.target } }
  }
}

// ---------- the answer ----------

export type Answer =
  | { kind: 'discount'; label: string; r: DiscountResult }
  | { kind: 'compare'; a: OfferDraft; b: OfferDraft; r: CompareResult }
  | { kind: 'total'; items: { label: string; amount: number }[]; r: TotalResult }
  | { kind: 'time'; label: string; now: number; target: number; r: TimeResult }

export interface Told {
  answer: Answer
  /** The one thing to know, in a few words. */
  headline: string
  /** A supporting line. */
  detail: string
  /** The amount worth comparing against the person's yardsticks, if any. */
  anchorAmount?: number
  anchor?: AnchorMatch | null
  /** Every figure a rephrased sentence is allowed to mention. */
  facts: string[]
}

/** Work out the answer for the current tab. Returns null while fields are incomplete. */
export function tell(kind: Kind, d: Draft, anchors: Anchor[]): Told | null {
  const m = (c: number) => formatMoney(c, d.currency)

  if (kind === 'discount') {
    const price = parseMoney(d.discount.price)
    const pct = Number(d.discount.percentOff)
    if (price === null || price <= 0 || !(pct > 0 && pct <= 100)) return null
    const r = discount(price, pct)
    const anchor = bestAnchor(r.pay, anchors)
    const off = shareWords(pct / 100)
    return {
      answer: { kind, label: d.discount.label || 'This', r },
      headline: `You pay ${m(r.pay)}`,
      detail: `You save ${m(r.save)}. That is ${off} off the price.`,
      anchorAmount: r.pay, anchor,
      facts: [`full price ${m(r.price)}`, `you pay ${m(r.pay)}`, `you save ${m(r.save)}`, `that is ${off} off`,
        ...(anchor ? [`${m(r.pay)} is ${anchor.phrase}`] : [])],
    }
  }

  if (kind === 'compare') {
    const { a, b } = d.compare
    const pa = parseMoney(a.price), pb = parseMoney(b.price)
    const qa = Number(a.quantity), qb = Number(b.quantity)
    if (pa === null || pb === null || !(qa > 0) || !(qb > 0)) return null
    const r = compare(
      { label: a.label, price: pa, quantity: qa, unit: a.unit },
      { label: b.label, price: pb, quantity: qb, unit: b.unit },
    )
    if (!r.comparable) {
      return {
        answer: { kind, a, b, r },
        headline: 'These can’t be compared',
        detail: 'One is measured by weight and the other by volume or count. Pick the same kind of unit for both.',
        facts: [],
      }
    }
    if (r.cheaper === 'same') {
      return {
        answer: { kind, a, b, r },
        headline: 'They cost the same',
        detail: `For ${r.sharedLabel}, both cost about ${m(Math.round(r.perShared[0]))}. Pick whichever size suits you.`,
        facts: [`both cost about ${m(Math.round(r.perShared[0]))} for ${r.sharedLabel}`],
      }
    }
    const win = r.cheaper === 'a' ? a : b
    const lose = r.cheaper === 'a' ? b : a
    const more = r.extraShare >= 1.05 ? 'more than double' : r.extraShare >= 0.95 ? 'double' : `${shareWords(r.extraShare)} more`
    return {
      answer: { kind, a, b, r },
      headline: `${win.label} is cheaper`,
      detail: `${lose.label} costs ${more} for the same amount.`,
      facts: [`${win.label} is cheaper`, `${lose.label} costs ${more} for the same amount`,
        `${a.label}: ${m(Math.round(r.perShared[0]))} for ${r.sharedLabel}`,
        `${b.label}: ${m(Math.round(r.perShared[1]))} for ${r.sharedLabel}`],
    }
  }

  if (kind === 'total') {
    const items = d.total.items
      .map((i) => ({ label: i.label || 'Item', amount: parseMoney(i.amount) }))
      .filter((i): i is { label: string; amount: number } => i.amount !== null && i.amount > 0)
    if (items.length === 0) return null
    const have = d.total.have.trim() ? parseMoney(d.total.have) ?? undefined : undefined
    const r = total(items, have)
    const anchor = bestAnchor(r.total, anchors)
    const facts = [`total ${m(r.total)}`, ...(anchor ? [`${m(r.total)} is ${anchor.phrase}`] : [])]
    if (r.have === undefined) {
      return { answer: { kind, items, r }, headline: `It comes to ${m(r.total)}`, detail: `${items.length} ${items.length === 1 ? 'thing' : 'things'} added up.`, anchorAmount: r.total, anchor, facts }
    }
    return {
      answer: { kind, items, r },
      headline: r.enough ? (r.difference === 0 ? 'You have exactly enough' : 'You have enough') : `You are ${m(r.difference!)} short`,
      detail: r.enough
        ? `It comes to ${m(r.total)}. You get ${m(r.difference!)} back from ${m(r.have)}.`
        : `It comes to ${m(r.total)}. You have ${m(r.have)}.`,
      anchorAmount: r.total, anchor,
      facts: [...facts, `you have ${m(r.have)}`, r.enough ? `you get ${m(r.difference!)} back` : `you are ${m(r.difference!)} short`],
    }
  }

  const now = parseClock(d.time.now), target = parseClock(d.time.target)
  if (now === null || target === null) return null
  const r = timeUntil(now, target)
  const label = d.time.label || 'It'
  return {
    answer: { kind: 'time', label, now, target, r },
    headline: r.minutes === 0 ? 'It is now' : formatDuration(r.minutes),
    detail: r.tomorrow
      ? `${formatClock(target)} has already passed today. This is the wait until ${formatClock(target)} tomorrow.`
      : `${label} is at ${formatClock(target)}. It is ${formatClock(now)} now.`,
    facts: [`${formatDuration(r.minutes)} from now`, `at ${formatClock(target)}`, `now ${formatClock(now)}`],
  }
}

// ---------- yardsticks (anchors) ----------

const KEY = 'numberlens.anchors.v1'

export const DEFAULT_ANCHORS: Anchor[] = [
  { id: 'coffee', label: 'a coffee', plural: 'coffees', amount: 400 },
  { id: 'hour', label: 'an hour of your work', plural: 'hours of your work', amount: 1500 },
  { id: 'shop', label: 'a week of groceries', plural: 'weeks of groceries', amount: 8000 },
]

export function loadAnchors(): Anchor[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw) as Anchor[]
  } catch { /* private mode or bad data: fall through to defaults */ }
  return DEFAULT_ANCHORS
}

export function saveAnchors(a: Anchor[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(a)) } catch { /* ignore */ }
}
