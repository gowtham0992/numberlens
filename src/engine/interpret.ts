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
  | { kind: 'discount'; label: string; price: string; percentOff: string; now: string }
  | { kind: 'compare'; a: OfferFields; b: OfferFields }
  | { kind: 'total'; items: { label: string; amount: string }[]; have?: string; printedTotal?: string }
  | { kind: 'time'; label: string; target: string; now?: string }
  | { kind: 'bill'; label: string; amount: string; due: string; minimum: string }
)

/** Lines on a receipt that are not things you bought. Tax and tips stay in: they are part of what you pay. */
const NOT_AN_ITEM = /\b(sub\s*-?total|total|change|cash|card|visa|mastercard|amex|debit|credit|tender(ed)?|balance|amount\s+due|paid|payment|rounding)\b/i

/** Tax lines, in the languages of the receipts we have seen. */
export const TAX_LINE = /\b(tax|vat|gst|hst|iva|btw|ptu|mwst|ust|tva|moms)\b|부가|税/i

/** "5 x 0,75" or "2 @ 1.99": the working-out printed under an item, not an item itself. */
const WORKING_LINE = /^\W*\d+([.,]\d+)?\s*(kg|g|l)?\s*[x×@]\s*[\d.,]+/i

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
      // "Was 16, now 11" prints no percent. Keep both prices; the saving is worked out from them in code.
      const sale = money(raw.salePrice)
      let now = price !== null && sale !== null && parseMoney(sale)! < parseMoney(price)! ? sale : ''
      // A label that gives both a percent and a new price must agree with itself.
      // If it does, the percent is kept (one source of truth). If not, neither is trusted.
      let pctOut = pct
      if (pct !== null && now) {
        const implied = Math.round(parseMoney(price!)! * (1 - Number(pct) / 100))
        if (Math.abs(implied - parseMoney(now)!) <= Math.max(1, parseMoney(price!)! * 0.01)) now = ''
        else { unsure.push('discount.percentOff', 'discount.now'); pctOut = null; now = '' }
      }
      if (price === null && pct === null) return null
      if (price === null) unsure.push('discount.price')
      if (pct === null && !now && !unsure.includes('discount.percentOff')) unsure.push('discount.percentOff')
      return { ...base, kind: 'discount', label, price: price ?? '', percentOff: pctOut ?? '', now }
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
      let lines = items
        // A line may be negative: receipts print discounts and coupons as minus amounts.
        .map((i) => ({ label: text(i.label) || 'Item', amount: money(i.amount, true) }))
        .filter((l): l is { label: string; amount: string } => l.amount !== null)
        .filter((l) => !NOT_AN_ITEM.test(l.label))
        .slice(0, 40)
      // On-device, the model sometimes copies a receipt's TOTAL into moneyInHand. Only typed text can state it.
      const have = from === 'text' ? money(raw.moneyInHand) : null
      // "1.393/l" or "2.50 per kg" is a price per unit printed on a shelf label, not a total to check against.
      const perUnit = typeof raw.printedTotal === 'string' && /\/|\b(per|pro|par|por|je)\b|à/i.test(raw.printedTotal)
      const printed = perUnit ? null : money(raw.printedTotal)
      // A card slip prints only a total. That total is the one thing bought.
      if (lines.length === 0 && printed !== null) lines = [{ label: label || 'Total', amount: printed }]
      if (lines.length === 0) return null
      const sum = (ls: typeof lines) => ls.reduce((acc, l) => acc + parseMoney(l.amount)!, 0)
      if (printed !== null) {
        const target = parseMoney(printed)!
        if (Math.abs(sum(lines) - target) > 1) {
          // Many receipts print the tax that is already INSIDE the prices ("di cui IVA", "BTW", "incl. VAT").
          // If leaving the tax lines out makes the lines match the printed total, that is what happened.
          // Receipts also print "5 x 0,75" under an item as its working-out, which a model may list as a second item.
          const noTax = lines.filter((l) => !TAX_LINE.test(l.label))
          const noWorking = lines.filter((l) => !WORKING_LINE.test(l.label))
          const noBoth = noTax.filter((l) => !WORKING_LINE.test(l.label))
          // Items come first on a receipt; totals and tax breakdowns follow, in any language.
          // So also try the leading lines alone: the longest run from the top that adds up to the printed total.
          // That is only trusted when the lines left over are themselves a breakdown of the same total
          // (net + tax = total). Otherwise a real item could be dropped to make the sums agree.
          // The leftover must be at least two lines that sum to the total (net + tax), or must begin with
          // the total restated. A single leftover line could be a real item, so it is never dropped this way.
          const leading = lines.map((_, i) => lines.slice(0, i + 1)).reverse().filter((ls) => {
            const rest = lines.slice(ls.length)
            // "Restates the total" is only believed with three or more leftover lines (total, then a tax
            // breakdown). With two, the second could be a real item and the receipt simply inconsistent.
            const restatesTotal = rest.length >= 3 && Math.abs(parseMoney(rest[0].amount)! - target) <= 1
            return (rest.length >= 2 && Math.abs(sum(rest) - target) <= 1) || restatesTotal
          })
          const fixed = [noTax, noWorking, noBoth, ...leading].find((ls) => ls.length > 0 && ls.length < lines.length && Math.abs(sum(ls) - target) <= 1)
          if (fixed) lines = fixed
          // Still disagreeing with the receipt's own total: something was misread or missed.
          else unsure.push('total.items')
        }
      }
      if (sum(lines) <= 0) {
        // The lines read are unusable (an online order page, say, where the item's own price was missed
        // and only the discount and fees were read). If the page's own total was read, that is what was
        // charged: answer with it, and flag the list so the person checks it.
        if (printed === null) return null
        lines = [{ label: label || 'Total', amount: printed }]
        if (!unsure.includes('total.items')) unsure.push('total.items')
      }
      return { ...base, kind: 'total', items: lines, ...(have !== null ? { have } : {}), ...(printed !== null ? { printedTotal: printed } : {}) }
    }

    case 'time': {
      const target = text(raw.targetTime)
      if (parseClock(target) === null) return null
      const nowText = text(raw.nowTime)
      const now = nowText && parseClock(nowText) !== null ? nowText : undefined
      if (from === 'photo') {
        // A busy departure screen is the one kind of photo this app has been seen to read wrongly.
        // Two tells are flagged rather than trusted:
        if (now !== undefined && parseClock(now) === parseClock(target)) {
          // the station clock was taken for the departure time (or the other way round);
          unsure.push('time.target', 'time.now')
        } else if (now === undefined) {
          // no clock was read, so the wait would be worked out from this device's clock,
          // which is only right if the photo was taken just now.
          unsure.push('time.now')
        }
      }
      return { ...base, kind: 'time', label, target, ...(now !== undefined ? { now } : {}) }
    }

    case 'bill': {
      const amount = money(raw.amountDue)
      const minimum = money(raw.minimumDue)
      const dueText = text(raw.dueDate)
      const due = dueText ? parseDate(dueText, today) : null
      if (amount === null && !due) return null
      if (amount === null) unsure.push('bill.amount')
      // A due date years away or long past is far more likely a misread than a real bill.
      const plausible = due && Math.abs(daysBetween(today, due)) <= 400
      if (!plausible) unsure.push('bill.due')
      return {
        ...base, kind: 'bill', label, amount: amount ?? '',
        // A minimum payment only makes sense when it is less than the full amount.
        minimum: minimum !== null && amount !== null && parseMoney(minimum)! < parseMoney(amount)! ? minimum : '',
        due: plausible ? `${due.y}-${String(due.m).padStart(2, '0')}-${String(due.d).padStart(2, '0')}` : '',
      }
    }

    default:
      return null
  }
}

/** A sane amount as a plain string ("12.50"), or null. Positive unless `allowNegative` (discount lines). */
function money(v: unknown, allowNegative = false): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const cents = parseMoney(v)
  if (cents === null || cents === 0 || Math.abs(cents) >= 1_000_000_000) return null
  if (cents < 0 && !allowNegative) return null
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

/** A name the model gave. A placeholder it wrote for "nothing here" is not a name and must not reach the screen. */
function text(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 60) : ''
  return /^\[.*\]$/.test(s) || /^(n\/?a|none|null|unknown|no items?(?: listed)?)$/i.test(s) ? '' : s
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
  if (!/^[A-Za-z]{3}$/.test(s)) return undefined
  // Three letters are not enough: the code has to be a real currency, or the answer would be labelled with nonsense.
  const code = s.toUpperCase()
  try {
    const known = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('currency')
    return !known || known.includes(code) ? code : undefined
  } catch {
    return code
  }
}

function stripFence(s: string): string {
  return s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
}
