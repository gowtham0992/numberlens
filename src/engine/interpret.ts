import { daysBetween, normaliseUnit, parseClock, parseDate, parseMoney, trimNumber, type Ymd } from './engine'

/**
 * Turn the model's raw JSON into a Reading the app can show.
 *
 * The model is treated as an unreliable reader. Every figure is re-parsed and
 * range-checked here. A figure that does not hold up is left BLANK and its
 * field is listed in `unsure`, so the person is shown exactly which box the
 * app could not read. Nothing is ever filled in with a guess: no default
 * quantity, no default currency, no default time.
 *
 * Returning null means there was nothing usable at all.
 */

export type Kind = 'discount' | 'compare' | 'total' | 'time' | 'bill'

export interface OfferFields { label: string; price: string; quantity: string; unit: string }

export type Reading = { unsure: string[]; currency?: string } & (
  | { kind: 'discount'; label: string; price: string; percentOff: string }
  | { kind: 'compare'; a: OfferFields; b: OfferFields }
  | { kind: 'total'; items: { label: string; amount: string }[]; have?: string; printedTotal?: string }
  | { kind: 'time'; label: string; target: string; now?: string }
  | { kind: 'bill'; label: string; amount: string; due: string }
)

/** Lines on a receipt that are not things you bought. Tax and tips stay in: they are part of what you pay. */
const NOT_AN_ITEM = /\b(sub\s*-?total|total|change|cash|card|visa|mastercard|amex|debit|credit|tender(ed)?|balance|amount\s+due|paid|payment|rounding)\b/i

const KNOWN_UNITS = new Set(['g', 'kg', 'oz', 'lb', 'ml', 'cl', 'l', 'fl oz', 'item'])

/** `from` matters: a photo of a receipt can never say how much money you are holding. */
export function toReading(rawJson: string, today: Ymd, from: 'photo' | 'text' = 'text'): Reading | null {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(stripFence(rawJson))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null

  const unsure: string[] = []
  const currency = cleanCurrency(raw.currency)
  const base = { unsure, ...(currency ? { currency } : {}) }
  const label = text(raw.label)
  const items = Array.isArray(raw.items) ? (raw.items as Record<string, unknown>[]).filter((i) => i && typeof i === 'object') : []

  switch (raw.kind) {
    case 'discount': {
      const price = money(raw.price)
      const pct = percent(raw.percentOff)
      if (price === null && pct === null) return null
      if (price === null) unsure.push('discount.price')
      if (pct === null) unsure.push('discount.percentOff')
      return { ...base, kind: 'discount', label, price: price ?? '', percentOff: pct ?? '' }
    }

    case 'compare': {
      const priced = items.filter((i) => money(i.amount) !== null)
      if (priced.length !== 2) return null
      const offers = priced.map((i, n): OfferFields => {
        const key = n === 0 ? 'a' : 'b'
        const q = Number(i.quantity)
        const unit = unitName(i.unit)
        if (!(q > 0)) unsure.push(`compare.${key}.quantity`)
        if (!unit) unsure.push(`compare.${key}.unit`)
        return { label: text(i.label), price: money(i.amount)!, quantity: q > 0 ? trimNumber(q) : '', unit }
      })
      // Two options with the same name can't be told apart in the answer.
      if (!offers[0].label || !offers[1].label || offers[0].label.toLowerCase() === offers[1].label.toLowerCase()) {
        const size = (o: OfferFields) => (o.quantity && o.unit ? `${o.quantity} ${o.unit}` : '')
        const name = offers[0].label || offers[1].label
        const sa = size(offers[0]), sb = size(offers[1])
        offers[0].label = sa && sa !== sb ? `${sa} ${name}`.trim() : 'First one'
        offers[1].label = sb && sa !== sb ? `${sb} ${name}`.trim() : 'Second one'
      }
      return { ...base, kind: 'compare', a: offers[0], b: offers[1] }
    }

    case 'total': {
      const lines = items
        .map((i) => ({ label: text(i.label) || 'Item', amount: money(i.amount) }))
        .filter((l): l is { label: string; amount: string } => l.amount !== null)
        .filter((l) => !NOT_AN_ITEM.test(l.label))
        .slice(0, 40)
      // On-device, the model sometimes copies a receipt's TOTAL into moneyInHand. Only typed text can state it.
      const have = from === 'text' ? money(raw.moneyInHand) : null
      const printed = money(raw.printedTotal)
      if (lines.length === 0) return null
      if (printed !== null) {
        const sum = lines.reduce((s, l) => s + parseMoney(l.amount)!, 0)
        // The receipt's own total disagrees with the lines we read: something was misread or missed.
        if (Math.abs(sum - parseMoney(printed)!) > 1) unsure.push('total.items')
      }
      return { ...base, kind: 'total', items: lines, ...(have !== null ? { have } : {}), ...(printed !== null ? { printedTotal: printed } : {}) }
    }

    case 'time': {
      const target = text(raw.targetTime)
      if (parseClock(target) === null) return null
      const now = text(raw.nowTime)
      return { ...base, kind: 'time', label, target, ...(now && parseClock(now) !== null ? { now } : {}) }
    }

    case 'bill': {
      const amount = money(raw.amountDue)
      const dueText = text(raw.dueDate)
      const due = dueText ? parseDate(dueText, today) : null
      if (amount === null && !due) return null
      if (amount === null) unsure.push('bill.amount')
      // A due date years away or long past is far more likely a misread than a real bill.
      const plausible = due && Math.abs(daysBetween(today, due)) <= 400
      if (!plausible) unsure.push('bill.due')
      return {
        ...base, kind: 'bill', label, amount: amount ?? '',
        due: plausible ? `${due.y}-${String(due.m).padStart(2, '0')}-${String(due.d).padStart(2, '0')}` : '',
      }
    }

    default:
      return null
  }
}

/** A positive, sane amount as a plain string ("12.50"), or null. */
function money(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const cents = parseMoney(v)
  if (cents === null || cents <= 0 || cents >= 1_000_000_000) return null
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)
}

function percent(v: unknown): string | null {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : Number(v)
  return Number.isFinite(n) && n > 0 && n < 100 ? trimNumber(n) : null
}

function unitName(v: unknown): string {
  const raw = text(v)
  if (!raw) return ''
  const u = normaliseUnit(raw)
  // normaliseUnit maps aliases onto a base unit; recover the canonical short name.
  const cleaned = raw.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()
  if (KNOWN_UNITS.has(cleaned)) return cleaned
  if (u.base === 'item') return 'item'
  const byAlias: Record<string, string> = {
    gram: 'g', grams: 'g', kilogram: 'kg', kilograms: 'kg', kilo: 'kg', kilos: 'kg', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
    millilitre: 'ml', millilitres: 'ml', milliliter: 'ml', milliliters: 'ml', ounce: 'oz', ounces: 'oz', pound: 'lb', pounds: 'lb', lbs: 'lb',
    'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz', floz: 'fl oz', centilitre: 'cl', centiliter: 'cl', kgs: 'kg', ltr: 'l',
  }
  return byAlias[cleaned] ?? ''
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 60) : ''
}

const SYMBOLS: [RegExp, string][] = [
  [/^(us\s*\$|\$\s*us|usd)$/i, 'USD'], [/^(ca\s*\$|c\$|cad)$/i, 'CAD'], [/^(a\s*\$|au\s*\$|aud)$/i, 'AUD'],
  [/^\$$/, 'USD'], [/^£$/, 'GBP'], [/^€$/, 'EUR'], [/^(₹|rs\.?|inr)$/i, 'INR'], [/^(¥|jpy|yen)$/i, 'JPY'],
]

/** An ISO code we recognise, or undefined. Unknown is left unknown: the app keeps the person's own currency. */
function cleanCurrency(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) return undefined
  for (const [re, code] of SYMBOLS) if (re.test(s)) return code
  return /^[A-Za-z]{3}$/.test(s) ? s.toUpperCase() : undefined
}

function stripFence(s: string): string {
  return s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
}
