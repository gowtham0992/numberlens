/**
 * The arithmetic engine.
 *
 * Every number NumberLens shows is computed here, in plain deterministic code.
 * The language model only READS numbers out of a photo or page and, later,
 * phrases a sentence around results this file produced. It never does sums:
 * small models get arithmetic wrong, and a person with dyscalculia is the
 * last person who should be asked to double-check them.
 *
 * Money is held in integer minor units (cents/pence) so 0.1 + 0.2 can't bite.
 */

export type Cents = number

export type Situation =
  | { kind: 'discount'; label: string; currency: string; price: Cents; percentOff: number }
  | { kind: 'compare'; currency: string; a: Offer; b: Offer }
  | { kind: 'total'; currency: string; items: LineItem[]; have?: Cents }
  | { kind: 'time'; label: string; now: string; target: string }

export interface Offer {
  label: string
  price: Cents
  quantity: number
  unit: string
}

export interface LineItem {
  label: string
  amount: Cents
}

export interface Anchor {
  id: string
  /** e.g. "an hour of your work", "a week of groceries" */
  label: string
  plural: string
  amount: Cents
}

// ---------- money ----------

/** "£12.50", "12,50 €", "$1,299" -> integer cents. Returns null if unreadable. */
export function parseMoney(input: string | number): Cents | null {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null
  let s = input.replace(/[^\d.,-]/g, '')
  if (!/\d/.test(s)) return null
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  const decimalAt = Math.max(lastDot, lastComma)
  // A separator followed by exactly 1-2 digits at the end is the decimal mark;
  // anything else (1,299 / 1.299.000) is a thousands separator.
  if (decimalAt !== -1 && s.length - decimalAt - 1 <= 2 && s.length - decimalAt - 1 >= 1) {
    const whole = s.slice(0, decimalAt).replace(/[.,]/g, '')
    const frac = s.slice(decimalAt + 1).padEnd(2, '0')
    s = `${whole || '0'}.${frac}`
  } else {
    s = s.replace(/[.,]/g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

export function formatMoney(cents: Cents, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`
  }
}

// ---------- discount ----------

export interface DiscountResult {
  price: Cents
  save: Cents
  pay: Cents
  /** share of the original price you still pay, 0..1 */
  payShare: number
}

export function discount(price: Cents, percentOff: number): DiscountResult {
  const pct = clamp(percentOff, 0, 100)
  const save = Math.round((price * pct) / 100)
  const pay = price - save
  return { price, save, pay, payShare: price === 0 ? 0 : pay / price }
}

// ---------- compare ----------

const UNIT_TO_BASE: Record<string, { base: string; factor: number }> = {
  g: { base: 'g', factor: 1 },
  kg: { base: 'g', factor: 1000 },
  oz: { base: 'g', factor: 28.3495 },
  lb: { base: 'g', factor: 453.592 },
  ml: { base: 'ml', factor: 1 },
  cl: { base: 'ml', factor: 10 },
  l: { base: 'ml', factor: 1000 },
  'fl oz': { base: 'ml', factor: 29.5735 },
}

export function normaliseUnit(unit: string): { base: string; factor: number } {
  const u = unit.trim().toLowerCase().replace(/\.$/, '').replace(/s$/, '')
  const alias: Record<string, string> = {
    gram: 'g', kilogram: 'kg', kilo: 'kg', litre: 'l', liter: 'l', millilitre: 'ml',
    milliliter: 'ml', ounce: 'oz', pound: 'lb', lb: 'lb',
  }
  const key = alias[u] ?? u
  return UNIT_TO_BASE[key] ?? { base: key || 'item', factor: 1 }
}

export interface CompareResult {
  comparable: boolean
  /** price in cents for the same shared amount of each offer */
  perShared: [number, number]
  /** human label for that shared amount, e.g. "100 g" or "1 item" */
  sharedLabel: string
  cheaper: 'a' | 'b' | 'same'
  /** how much more the dearer one costs, as a share of the cheaper (0.25 = a quarter more) */
  extraShare: number
}

export function compare(a: Offer, b: Offer): CompareResult {
  const ua = normaliseUnit(a.unit)
  const ub = normaliseUnit(b.unit)
  const qa = a.quantity * ua.factor
  const qb = b.quantity * ub.factor
  if (ua.base !== ub.base || qa <= 0 || qb <= 0) {
    return { comparable: false, perShared: [a.price, b.price], sharedLabel: '', cheaper: 'same', extraShare: 0 }
  }
  const shared = ua.base === 'g' || ua.base === 'ml' ? 100 : 1
  const pa = (a.price / qa) * shared
  const pb = (b.price / qb) * shared
  // Treat a difference under 1% as "the same": it isn't worth a decision.
  const low = Math.min(pa, pb)
  const extraShare = low === 0 ? 0 : Math.abs(pa - pb) / low
  const cheaper = extraShare < 0.01 ? 'same' : pa < pb ? 'a' : 'b'
  return {
    comparable: true,
    perShared: [pa, pb],
    sharedLabel: `${shared} ${ua.base}`,
    cheaper,
    extraShare: cheaper === 'same' ? 0 : extraShare,
  }
}

// ---------- total / do I have enough ----------

export interface TotalResult {
  total: Cents
  have?: Cents
  enough?: boolean
  /** change you get back (enough) or what you are short by (not enough) */
  difference?: Cents
}

export function total(items: LineItem[], have?: Cents): TotalResult {
  const sum = items.reduce((acc, i) => acc + i.amount, 0)
  if (have === undefined) return { total: sum }
  return { total: sum, have, enough: have >= sum, difference: Math.abs(have - sum) }
}

// ---------- time ----------

/** "14:05", "2:05 pm", "9am" -> minutes after midnight. null if unreadable. */
export function parseClock(input: string): number | null {
  const m = input.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  const mer = m[3]?.replace(/\./g, '')
  if (min > 59) return null
  if (mer) {
    if (h < 1 || h > 12) return null
    if (mer === 'pm' && h !== 12) h += 12
    if (mer === 'am' && h === 12) h = 0
  } else if (h > 23) return null
  return h * 60 + min
}

export interface TimeResult {
  minutes: number
  hours: number
  restMinutes: number
  /** true when the target is earlier on the clock, so it must be tomorrow */
  tomorrow: boolean
}

export function timeUntil(now: number, target: number): TimeResult {
  const tomorrow = target < now
  const minutes = tomorrow ? target + 1440 - now : target - now
  return { minutes, hours: Math.floor(minutes / 60), restMinutes: minutes % 60, tomorrow }
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const hp = h === 1 ? '1 hour' : `${h} hours`
  const mp = m === 1 ? '1 minute' : `${m} minutes`
  if (h === 0) return mp
  if (m === 0) return hp
  return `${hp} ${mp}`
}

export function formatClock(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

// ---------- anchors: turning an amount into something familiar ----------

export interface AnchorMatch {
  anchor: Anchor
  /** exact ratio amount / anchor.amount */
  ratio: number
  /** ratio snapped to a quantity people can picture (halves, then wholes) */
  friendly: number
  phrase: string
}

/** Snap to the nearest half below 5, nearest whole above. Never returns 0. */
export function friendlyCount(ratio: number): number {
  if (ratio < 0.375) return 0.25
  if (ratio < 5) return Math.max(0.5, Math.round(ratio * 2) / 2)
  return Math.round(ratio)
}

function countWords(n: number, a: Anchor): string {
  if (n === 0.25) return `a quarter of ${a.label}`
  if (n === 0.5) return `half of ${a.label}`
  if (n === 1) return a.label
  if (n === 1.5) return `${a.label} and a half`
  if (n % 1 === 0.5) return `${Math.floor(n)} and a half ${a.plural}`
  return `${n} ${a.plural}`
}

/**
 * Pick the anchor that gives the easiest picture: the one whose count lands
 * closest to a small whole number (ideally 1 to 5).
 */
export function bestAnchor(amount: Cents, anchors: Anchor[]): AnchorMatch | null {
  const usable = anchors.filter((a) => a.amount > 0)
  if (usable.length === 0 || amount <= 0) return null
  const scored = usable.map((anchor) => {
    const ratio = amount / anchor.amount
    const friendly = friendlyCount(ratio)
    // Prefer counts in the 1..5 range, then counts that needed little rounding.
    const rangePenalty = ratio < 0.5 ? 2 : ratio > 12 ? 2 + Math.log10(ratio) : ratio > 5 ? 1 : 0
    const roundPenalty = Math.abs(ratio - friendly) / Math.max(ratio, 0.25)
    return { anchor, ratio, friendly, score: rangePenalty + roundPenalty }
  })
  scored.sort((x, y) => x.score - y.score)
  const best = scored[0]
  const exact = Math.abs(best.ratio - best.friendly) < 0.02
  return {
    anchor: best.anchor,
    ratio: best.ratio,
    friendly: best.friendly,
    phrase: `${exact ? '' : 'about '}${countWords(best.friendly, best.anchor)}`,
  }
}

/** A plain-words version of a share, e.g. 0.25 -> "a quarter". */
export function shareWords(share: number): string {
  const table: [number, string][] = [
    [0.1, 'a tenth'], [0.2, 'a fifth'], [0.25, 'a quarter'], [1 / 3, 'a third'],
    [0.5, 'half'], [2 / 3, 'two thirds'], [0.75, 'three quarters'], [1, 'all'],
  ]
  let best = table[0]
  for (const row of table) if (Math.abs(row[0] - share) < Math.abs(best[0] - share)) best = row
  const exact = Math.abs(best[0] - share) < 0.005
  return `${exact ? '' : 'about '}${best[1]}`
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}
