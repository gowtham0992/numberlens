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

/**
 * "£12.50", "12,50 €", "$1,299" -> integer cents. Returns null if unreadable
 * or ambiguous. "2-pack $5.00" reads the figure next to the currency sign;
 * "3 for 5" has two bare numbers and no sign, so it is refused, not guessed.
 */
export function parseMoney(input: string | number): Cents | null {
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null
  const text = input.trim()
  const signed = text.match(/[$£€₹¥]\s*(\d[\d.,]*)/) ?? text.match(/(\d[\d.,]*)\s*(?:[$£€₹¥]|[A-Z]{3}\b)/)
  const tokens = text.match(/\d[\d.,]*/g) ?? []
  const token = signed ? signed[1] : tokens.length === 1 ? tokens[0] : null
  if (!token) return null
  const negative = /^\s*[-−]/.test(text) || /[-−]\s*[$£€₹¥]/.test(text)
  let s = token.replace(/[.,]+$/, '')
  const decimalAt = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  const tail = s.length - decimalAt - 1
  // A separator followed by 1-2 digits at the end is the decimal mark;
  // anything else (1,299 / 1.299.000) is a thousands separator.
  if (decimalAt !== -1 && tail >= 1 && tail <= 2) {
    s = `${s.slice(0, decimalAt).replace(/[.,]/g, '') || '0'}.${s.slice(decimalAt + 1).padEnd(2, '0')}`
  } else {
    s = s.replace(/[.,]/g, '')
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100) * (negative ? -1 : 1)
}

export function formatMoney(cents: Cents, currency = 'USD'): string {
  try {
    // Yen and won have no smaller unit: never print ¥127.50.
    const whole = new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 0
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: whole || cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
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

/** "Was 30,000, now 10,000": exact, with no percentage in between to round. */
export function discountTo(price: Cents, now: Cents): DiscountResult {
  const pay = Math.min(Math.max(now, 0), price)
  return { price, save: price - pay, pay, payShare: price === 0 ? 0 : pay / price }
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
  const u = unit.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').replace(/(?<!o)s$/, '')
  const alias: Record<string, string> = {
    gram: 'g', kilogram: 'kg', kilo: 'kg', litre: 'l', liter: 'l', millilitre: 'ml',
    milliliter: 'ml', ounce: 'oz', pound: 'lb', lb: 'lb', centilitre: 'cl', centiliter: 'cl',
    'fluid ounce': 'fl oz', floz: 'fl oz', each: 'item', ea: 'item', pc: 'item', piece: 'item', pack: 'item', ct: 'item', count: 'item',
  }
  const key = alias[u] ?? u
  return UNIT_TO_BASE[key] ?? { base: key || 'item', factor: 1 }
}

export interface CompareResult {
  comparable: boolean
  /** why not, when comparable is false */
  reason?: 'units' | 'numbers'
  /**
   * What each option costs for the SAME amount: the bigger pack's amount.
   * "To get 1 kg: small bags cost 5.00, the big bag costs 4.20." Whole
   * prices, not per-100-g rates, so nobody has to read 0.42 against 0.50.
   */
  costForSame: [Cents, Cents]
  /** the shared amount in the bigger pack's own words, e.g. "1 kg" or "3 items" */
  sameLabel: string
  /** how many of each option it takes to reach that amount, e.g. [2, 1] for 500 g against 1 kg */
  packs: [number, number]
  /** each option's own size, e.g. ["500 g", "1 kg"] */
  sizes: [string, string]
  cheaper: 'a' | 'b' | 'same'
  /** what you save by picking the cheaper one, for that same amount */
  saving: Cents
  /** how much more the dearer one costs, as a share of the cheaper (0.25 = a quarter more) */
  extraShare: number
}

export function compare(a: Offer, b: Offer): CompareResult {
  const none = (reason: 'units' | 'numbers'): CompareResult =>
    ({ comparable: false, reason, costForSame: [a.price, b.price], sameLabel: '', packs: [1, 1], sizes: ['', ''], cheaper: 'same', saving: 0, extraShare: 0 })
  if (!(a.price > 0) || !(b.price > 0) || !(a.quantity > 0) || !(b.quantity > 0)) return none('numbers')
  const ua = normaliseUnit(a.unit)
  const ub = normaliseUnit(b.unit)
  if (ua.base !== ub.base) return none('units')
  const qa = a.quantity * ua.factor
  const qb = b.quantity * ub.factor
  const bigger = qa >= qb ? a : b
  const same = Math.max(qa, qb)
  const ca = Math.round((a.price / qa) * same)
  const cb = Math.round((b.price / qb) * same)
  const low = Math.min(ca, cb)
  const extraShare = Math.abs(ca - cb) / low
  // Under 1% apart is not worth a decision.
  const cheaper = extraShare < 0.01 ? 'same' : ca < cb ? 'a' : 'b'
  const word = (o: Offer) => (normaliseUnit(o.unit).base === 'item' ? (o.quantity === 1 ? 'item' : 'items') : o.unit.trim())
  const unitWord = word(bigger)
  return {
    comparable: true,
    packs: [same / qa, same / qb],
    sizes: [`${trimNumber(a.quantity)} ${word(a)}`, `${trimNumber(b.quantity)} ${word(b)}`],
    costForSame: [ca, cb],
    sameLabel: `${trimNumber(bigger.quantity)} ${unitWord}`,
    cheaper,
    saving: cheaper === 'same' ? 0 : Math.abs(ca - cb),
    extraShare: cheaper === 'same' ? 0 : extraShare,
  }
}

/** "500", "1,000", "0.75" -> a positive number, or null. Used for quantities. */
export function parseCount(input: string): number | null {
  const t = input.trim()
  const n = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

export function trimNumber(n: number): string {
  return String(Math.round(n * 100) / 100)
}

// ---------- total / do I have enough ----------

export interface TotalResult {
  /** the lines added up, before tax */
  subtotal: Cents
  tax: Cents
  total: Cents
  have?: Cents
  enough?: boolean
  /** change you get back (enough) or what you are short by (not enough) */
  difference?: Cents
}

export function total(items: LineItem[], have?: Cents, taxPercent = 0, currency?: string): TotalResult {
  const subtotal = items.reduce((acc, i) => acc + i.amount, 0)
  // Tax is rounded to an amount that can actually be paid: a whole yen, not half of one.
  const unit = currency ? payUnit(currency) : 1
  const tax = Math.round((subtotal * Math.min(Math.max(taxPercent, 0), 100)) / 100 / unit) * unit
  const sum = subtotal + tax
  if (have === undefined) return { subtotal, tax, total: sum }
  return { subtotal, tax, total: sum, have, enough: have >= sum, difference: Math.abs(have - sum) }
}

// ---------- sharing a bill ----------

export interface ShareResult {
  people: number
  tip: Cents
  /** the bill with the tip on top */
  withTip: Cents
  /** one person's part, rounded up so that together the parts always cover the bill */
  each: Cents
  /** what the parts add up to beyond the bill, because each part is rounded up */
  over: Cents
}

/** The smallest amount that can be paid, in cents: 1 for dollars, 100 for yen (which has no smaller unit). */
function payUnit(currency: string): Cents {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 0 ? 100 : 1
  } catch {
    return 1
  }
}

/** Split an amount between people, with an optional tip (a percent of the amount) added first. */
export function share(amount: Cents, people = 1, tipPercent = 0, currency = 'USD'): ShareResult {
  const unit = payUnit(currency)
  const n = clamp(Math.floor(people) || 1, 1, 99)
  const tip = Math.round((amount * clamp(tipPercent, 0, 100)) / 100 / unit) * unit
  const withTip = amount + tip
  const each = Math.ceil(withTip / n / unit) * unit
  return { people: n, tip, withTip, each, over: each * n - withTip }
}

const COUNT_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

/**
 * Sharing, as people say it in a typed sentence: "for 4 of us", "split between three", "plus a 15% tip".
 * Plain pattern matching, not the model: how a bill is shared is the person's choice.
 *
 * It is strict on purpose. A miss costs one tap on "4"; a false match silently divides someone's bill.
 * So a number only counts as people when the words around it say so: "split 2 pizzas", "between 2 stops"
 * and "split 50/50" (which means two, not fifty) must not be read as a head count.
 */
export function sharingFromText(text: string): { people?: number; tipPercent?: number } {
  const t = text.toLowerCase()
  // A whole number of people: never the "2" of "2.5 kg" or "2.50", and never part of a longer number.
  const n = '(?<![\\d.,/-])(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)(?![.,]?\\d)'
  const folk = '(?:people|persons|friends|adults|guests|diners)'
  // The number has to end the thought: nothing after it but a full stop, a comma, or "plus a tip".
  const ends = '(?=\\s*(?:$|[,.;!?+&]|plus\\b|with\\b|and a\\b|including\\b))'
  // "Split", "shared" and "divided" are about the bill only as verbs with a preposition after them:
  // a "share bag for 4 people" and a "banana split 2" are things on the bill, not ways of paying it.
  const verb = '\\b(?:split|splitting|shared?|sharing|divided?|dividing)\\b'
  const who = t.match(new RegExp(`${n} of us\\b`))
    ?? t.match(new RegExp(`${verb}[^.;:!?]{0,30}?\\b(?:between|among|amongst|by)\\s+(?:the\\s+)?${n}\\s+${folk}\\b`))
    ?? t.match(new RegExp(`${verb}[^.;:!?]{0,20}?${n}\\s+ways\\b`))
    ?? t.match(new RegExp(`${verb}[^.;:!?]{0,30}?\\b(?:between|among|amongst|by|into)\\s+(?:the\\s+)?${n}${ends}`))
  // "Split it 50/50" means two. "50/50 ground beef" is a product, so the verb has to come first.
  const halves = new RegExp(`${verb}[^.;:!?]{0,12}?(?:50\\s*[/:-]\\s*50|fifty[- ]fifty)\\b`).test(t)
  const people = who ? COUNT_WORDS[who[1]] ?? Number(who[1]) : halves ? 2 : undefined
  // A tip is a percent with the word "tip", "gratuity" or "service charge" beside it. "20% off" is a
  // discount, "15% service included" is already on the bill, and "service" alone can be a car service.
  const percent = '(?<![\\d.])(\\d{1,3}(?:\\.\\d)?)\\s*(?:%|percent|per cent)'
  const notTip = '(?!\\s*(?:off|discount|included|incl\\b|tax))'
  const tip = t.match(new RegExp(`${percent}\\s*(?:tip|gratuity|service charge)\\b${notTip}`))
    ?? t.match(new RegExp(`(?<![-\\w])(?:tip|gratuity|service charge)(?: of| is| at)?\\s*${percent}${notTip}`))
  const tipPercent = tip ? Number(tip[1]) : undefined
  return {
    ...(people !== undefined && people >= 2 && people <= 50 ? { people } : {}),
    ...(tipPercent !== undefined && tipPercent <= 100 ? { tipPercent } : {}),
  }
}

/** Notes and coins in everyday use, in cents, largest first. `note` marks paper money. */
const CASH: Record<string, { notes: number[]; coins: number[] }> = {
  USD: { notes: [10000, 5000, 2000, 1000, 500, 100], coins: [25, 10, 5, 1] },
  CAD: { notes: [10000, 5000, 2000, 1000, 500], coins: [200, 100, 25, 10, 5] },
  AUD: { notes: [10000, 5000, 2000, 1000, 500], coins: [200, 100, 50, 20, 10, 5] },
  GBP: { notes: [5000, 2000, 1000, 500], coins: [200, 100, 50, 20, 10, 5, 2, 1] },
  EUR: { notes: [10000, 5000, 2000, 1000, 500], coins: [200, 100, 50, 20, 10, 5, 2, 1] },
  INR: { notes: [50000, 20000, 10000, 5000, 2000, 1000], coins: [1000, 500, 200, 100] },
  JPY: { notes: [1000000, 500000, 100000], coins: [50000, 10000, 5000, 1000, 500, 100] },
}

export interface Piece { value: Cents; note: boolean }
export interface CashPlan {
  /** what to hand over, largest first */
  give: Piece[]
  /** what comes back, largest first (rounded to the smallest coin) */
  back: Piece[]
  backTotal: Cents
}

export function cashKnown(currency: string): boolean {
  return currency in CASH
}

/**
 * One simple way to pay in cash: a few notes that cover the total, and the
 * change to expect. Returns null for currencies we have no table for.
 *
 * The amount is first rounded to the smallest coin in use, the way a till
 * does where there are no 1-cent coins: 10.02 in Canada is paid as 10.00.
 */
export function cashPlan(amount: Cents, currency: string): CashPlan | null {
  const table = CASH[currency]
  if (!table || amount <= 0) return null
  const notes = table.notes
  const all = [...notes, ...table.coins]
  const smallest = all[all.length - 1]
  const smallestNote = notes[notes.length - 1]
  const due = Math.max(smallest, Math.round(amount / smallest) * smallest)

  // Big totals: take whole largest notes first, so the search below stays small at any size.
  const largest = notes[0]
  const bulk = Math.max(0, Math.floor(due / largest) - 1)
  const start = Array<number>(bulk).fill(largest)

  // Then try "take k more notes greedily, and top up with one note that covers the rest".
  // Prefer at most three notes; among those the least overpaid, then the fewest.
  // So 26.69 is a twenty and a ten, not a fifty.
  let best: number[] | null = null
  const rank = (give: number[]) => {
    const over = give.reduce((x, y) => x + y, 0) - due
    return [give.length <= 3 ? 0 : 1, give.length <= 3 ? over : give.length, give.length, over]
  }
  const consider = (give: number[]) => {
    if (give.reduce((x, y) => x + y, 0) < due) return
    if (!best) { best = give; return }
    const x = rank(give), y = rank(best)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { if (x[i] < y[i]) best = give; return }
  }
  const taken = [...start]
  let rest = due - bulk * largest
  for (let guard = 0; guard < 60; guard++) {
    if (rest <= 0) { consider([...taken]); break }
    const cover = [...notes].reverse().find((n) => n >= rest)
    if (cover) consider([...taken, cover])
    const next = notes.find((n) => n <= rest)
    if (!next) break
    taken.push(next)
    rest -= next
  }
  if (!best) return null
  const give = (best as number[]).sort((x, y) => y - x)
  let change = give.reduce((x, y) => x + y, 0) - due
  const backTotal = change
  const back: Piece[] = []
  for (const d of all) {
    while (change >= d && back.length < 24) { back.push({ value: d, note: d >= smallestNote }); change -= d }
  }
  return { give: give.map((value) => ({ value, note: true })), back, backTotal }
}

// ---------- time ----------

/** "14:05", "2:05 pm", "9am" -> minutes after midnight. null if unreadable. */
export function parseClock(input: string): number | null {
  // Seconds ("10:54:30", as station clocks show) are accepted and ignored.
  // A space between hours and minutes ("6 51", as a model read a station clock) is accepted too.
  const word = input.trim().toLowerCase().replace(/^12(?:[:.]00)?\s*/, '')
  if (word === 'midday' || word === 'noon') return 720
  if (word === 'midnight') return 0
  const m = input.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h ](\d{2}))?(?:[:.]\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/)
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
  /** set when the time went by a short while ago: minutes since it passed */
  missedBy?: number
}

/** A time that passed this recently is treated as "you just missed it", not "tomorrow". */
const JUST_MISSED = 180

export function timeUntil(now: number, target: number): TimeResult {
  const tomorrow = target < now
  const minutes = (target - now + 1440) % 1440
  // How long ago the time last came round, on a 24-hour circle, so that
  // 11:55 pm seen at 12:10 am counts as 15 minutes ago.
  const since = (now - target + 1440) % 1440
  return {
    minutes, hours: Math.floor(minutes / 60), restMinutes: minutes % 60, tomorrow,
    ...(since > 0 && since <= JUST_MISSED ? { missedBy: since } : {}),
  }
}

/**
 * Read a time that may have no am/pm. "3:30" with no marker could be either,
 * so pick the one a person most likely means given the time now: one that
 * passed within the last hour (they just missed it), else the next one coming.
 */
export function resolveClock(input: string, now: number): number | null {
  const direct = parseClock(input)
  if (direct === null) return null
  const marked = /[ap]\.?m|midday|noon|midnight/i.test(input)
  const hour = Math.floor(direct / 60)
  const leadingZero = /^\s*0\d/.test(input)
  if (marked || hour === 0 || hour > 12 || leadingZero) return direct
  const am = hour === 12 ? direct - 720 : direct
  const pm = am + 720
  const since = (t: number) => (now - t + 1440) % 1440
  const until = (t: number) => (t - now + 1440) % 1440
  const justPassed = [am, pm].filter((t) => since(t) > 0 && since(t) <= 60)
  if (justPassed.length) return justPassed[0]
  return until(am) <= until(pm) ? am : pm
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

/**
 * How long something takes, as typed: "20", "20 min", "1 hour 30", "1h30", "1:30". Returns minutes.
 */
export function parseMinutes(input: string): number | null {
  const s = input.trim().toLowerCase()
  const mins = '(?:m|min|mins|minute|minutes)'
  const hours = '(?:h|hr|hrs|hour|hours)'
  const plain = s.match(new RegExp(`^(\\d{1,3})\\s*${mins}?$`))
  if (plain) return Number(plain[1])
  // "1.5 hours"
  const part = s.match(new RegExp(`^(\\d{1,2}(?:\\.\\d{1,2})?)\\s*${hours}$`))
  if (part) return Math.round(Number(part[1]) * 60)
  // "1:30" needs both digits after the colon; "1 hour 30" and "1h30" need the minutes spelled or not, but present.
  const long = s.match(/^(\d{1,2}):(\d{2})$/) ?? s.match(new RegExp(`^(\\d{1,2})\\s*${hours}\\s*(?:and\\s*)?(\\d{1,2})\\s*${mins}?$`))
  if (!long) return null
  const rest = Number(long[2])
  return rest > 59 ? null : Number(long[1]) * 60 + rest
}

/** 12-hour time with am or pm, and "midday" and "midnight" by name, as plain-numbers guidance asks. */
export function formatClock(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  if (m === 0 && h === 12) return 'midday'
  if (m === 0 && h === 0) return 'midnight'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

// ---------- dates (bills) ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export interface Ymd { y: number; m: number; d: number }

function validYmd(y: number, m: number, d: number): Ymd | null {
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1)) return null
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return d <= last ? { y, m, d } : null
}

/**
 * "2026-11-28", "28 Nov 2026", "November 28, 2026", "28 Nov" (year from `today`).
 * All-numeric dates like 03/04/2026 are refused unless only one reading is
 * possible, because day/month order differs by country and a wrong guess
 * moves a due date by months.
 */
export function parseDate(input: string, today: Ymd): Ymd | null {
  const s = input.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ')
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return validYmd(+m[1], +m[2], +m[3])
  const named = s.match(/^(\d{1,2})\s+([a-z]{3,})\.?(?:\s+(\d{4}))?$/) // 28 nov 2026
  const named2 = s.match(/^([a-z]{3,})\.?\s+(\d{1,2})(?:\s+(\d{4}))?$/) // nov 28 2026
  const pick = named ? { d: +named[1], mon: named[2], y: named[3] } : named2 ? { d: +named2[2], mon: named2[1], y: named2[3] } : null
  if (pick) {
    const mi = MONTHS.indexOf(pick.mon.slice(0, 3))
    if (mi === -1) return null
    if (pick.y) return validYmd(+pick.y, mi + 1, pick.d)
    // No year printed: this year, unless that was more than half a year ago (then it means next year).
    // A bill dated "10 Oct" seen in mid-November is overdue, not due next October.
    const thisYear = validYmd(today.y, mi + 1, pick.d)
    if (thisYear && daysBetween(today, thisYear) >= -183) return thisYear
    return validYmd(today.y + 1, mi + 1, pick.d)
  }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) {
    const a = +m[1], b = +m[2], y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
    if (a > 12 && b <= 12) return validYmd(y, b, a)
    if (b > 12 && a <= 12) return validYmd(y, a, b)
    if (a === b) return validYmd(y, a, b)
    return null
  }
  return null
}

/** Whole days from `from` to `to`. Negative when `to` is in the past. */
export function daysBetween(from: Ymd, to: Ymd): number {
  return Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86_400_000)
}

export function formatDate(d: Ymd): string {
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(d.y, d.m - 1, d.d)))
}

/**
 * The one date written in a typed sentence: "due 3 December", "by Dec 3rd, 2026", "on 03/12/2026".
 * Plain pattern matching. A small model asked for a date tends to reshape it, and once turned
 * "3 December" into "2024-03-03"; the sentence itself is the better witness. Returns null when the
 * sentence holds no date, or more than one (then it is not clear which is the due date).
 */
export function dateFromText(text: string, today: Ymd): Ymd | null {
  const month = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?'
  const patterns = [
    `\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b`,
    `\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b`,
    `\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}(?:,?\\s+\\d{4})?`,
    `\\b${month}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?`,
  ]
  const found = [...text.toLowerCase().matchAll(new RegExp(patterns.join('|'), 'g'))].map((m) => m[0])
  if (found.length !== 1) return null
  return parseDate(found[0].replace(/\bof\s+/, '').replace(/\./g, (dot, i: number, all: string) => (/\d/.test(all[i - 1] ?? '') ? dot : '')), today)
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
  // Below a tenth there is no everyday fraction word, so do not pretend there is one.
  if (share < 0.075) return 'only a little'
  if (share > 0.9 && share < 0.995) return 'nearly all'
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
