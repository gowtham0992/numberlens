import { parseClock, parseMoney, type Situation } from './engine'

/**
 * Turn the model's raw JSON into a Situation the engine can trust.
 *
 * The model is treated as an unreliable reader: every figure is re-parsed
 * and range-checked here, and anything that doesn't hold up is dropped
 * rather than guessed. Returning null means "we couldn't read this", which
 * the UI says honestly instead of showing a made-up answer.
 */
export function toSituation(rawJson: string, nowClock: string): Situation | null {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(stripFence(rawJson))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null

  const currency = cleanCurrency(raw.currency)
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 60) : ''
  const items = Array.isArray(raw.items) ? (raw.items as Record<string, unknown>[]) : []

  switch (raw.kind) {
    case 'discount': {
      const price = money(raw.price)
      const pct = Number(raw.percentOff)
      if (price === null || !(pct > 0 && pct < 100)) return null
      return { kind: 'discount', label: label || 'This item', currency, price, percentOff: pct }
    }
    case 'compare': {
      const offers = items
        .map((i) => ({
          label: text(i.label) || 'Option',
          price: money(i.amount),
          quantity: Number(i.quantity) > 0 ? Number(i.quantity) : 1,
          unit: text(i.unit) || 'item',
        }))
        .filter((o): o is typeof o & { price: number } => o.price !== null)
      if (offers.length !== 2) return null
      return { kind: 'compare', currency, a: offers[0], b: offers[1] }
    }
    case 'total': {
      const lines = items
        .map((i) => ({ label: text(i.label) || 'Item', amount: money(i.amount) }))
        .filter((l): l is { label: string; amount: number } => l.amount !== null)
        // A model asked to skip total lines sometimes keeps them anyway.
        .filter((l) => !/^(sub)?total|^change|^cash|^balance|^amount due/i.test(l.label))
      if (lines.length === 0) return null
      return { kind: 'total', currency, items: lines.slice(0, 40) }
    }
    case 'time': {
      const t = text(raw.time)
      if (parseClock(t) === null) return null
      return { kind: 'time', label: label || 'It', now: nowClock, target: t }
    }
    default:
      return null
  }
}

function money(v: unknown): number | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const cents = parseMoney(v)
  // Reject negatives and absurd values (over ten million) as misreads.
  return cents !== null && cents > 0 && cents < 1_000_000_000 ? cents : null
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 60) : ''
}

function cleanCurrency(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : ''
  const symbols: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR', '¥': 'JPY' }
  if (symbols[s]) return symbols[s]
  return /^[A-Z]{3}$/.test(s) ? s : 'USD'
}

function stripFence(s: string): string {
  return s.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim()
}
