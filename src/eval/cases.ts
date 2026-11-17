import { parseMoney } from '../engine/engine'
import type { Reading } from '../engine/interpret'
import billPng from '../../test-images/bill.png'
import departuresPng from '../../test-images/departures.png'
import receiptMessyPng from '../../test-images/receipt-messy.png'
import receiptPng from '../../test-images/receipt.png'
import saleTagPng from '../../test-images/sale-tag.png'
import shelfPng from '../../test-images/shelf.png'

/**
 * Evaluation cases. Each one says what a correct read looks like; `check`
 * returns the list of things that were wrong (empty means it passed).
 * A case passes only if every checked figure is exactly right.
 */
export interface Case {
  id: string
  input: { text: string } | { image: string }
  check: (r: Reading | null) => string[]
}

const cents = (s: string | undefined) => (s ? parseMoney(s) : null)
const want = (ok: boolean, what: string) => (ok ? [] : [what])

function discount(price: number, pct: number, currency?: string) {
  return (r: Reading | null) => r?.kind !== 'discount' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(cents(r.price) === price, `price ${r.price || 'missing'}`),
    ...want(Number(r.percentOff) === pct, `percent ${r.percentOff || 'missing'}`),
    ...(currency ? want(r.currency === currency, `currency ${r.currency ?? 'missing'}`) : []),
  ]
}
function compare(a: [number, number, string], b: [number, number, string]) {
  return (r: Reading | null) => r?.kind !== 'compare' ? [`kind was ${r?.kind ?? 'nothing'}`] : [a, b].flatMap(([p, q, u], i) => {
    const o = i === 0 ? r.a : r.b
    return [
      ...want(cents(o.price) === p, `price ${i + 1}: ${o.price || 'missing'}`),
      ...want(Number(o.quantity) === q && o.unit === u, `size ${i + 1}: ${o.quantity || '?'} ${o.unit || '?'}`),
    ]
  }).concat(want(r.a.label.toLowerCase() !== r.b.label.toLowerCase(), 'same label twice'))
}
function total(sum: number, lines: number, have?: number, printed?: number) {
  return (r: Reading | null) => r?.kind !== 'total' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(r.items.length === lines, `${r.items.length} lines, wanted ${lines}`),
    ...want(r.items.reduce((s, i) => s + (cents(i.amount) ?? 0), 0) === sum, 'lines do not add up'),
    ...(have !== undefined ? want(cents(r.have) === have, `money in hand ${r.have ?? 'missing'}`) : want(r.have === undefined, `invented money in hand ${r.have}`)),
    ...(printed !== undefined ? want(cents(r.printedTotal) === printed, `printed total ${r.printedTotal ?? 'missing'}`) : []),
  ]
}
function time(target: string, now?: string) {
  const norm = (s?: string) => s?.toLowerCase().replace(/\s|\./g, '')
  return (r: Reading | null) => r?.kind !== 'time' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(norm(r.target) === norm(target), `target ${r.target}`),
    ...(now ? want(norm(r.now) === norm(now), `now ${r.now ?? 'missing'}`) : want(r.now === undefined, `invented now ${r.now}`)),
  ]
}
function bill(amount: number, due: string, currency?: string) {
  return (r: Reading | null) => r?.kind !== 'bill' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(cents(r.amount) === amount, `amount ${r.amount || 'missing'}`),
    ...want(r.due === due, `due ${r.due || 'missing'}`),
    ...(currency ? want(r.currency === currency, `currency ${r.currency ?? 'missing'}`) : []),
  ]
}
const nothing = (r: Reading | null) => want(r === null, `read a ${r?.kind}`)

export const CASES: Case[] = [
  { id: 'T01 placeholder: jacket 30% off (also a prompt example)', input: { text: 'Jacket was $40, now 30% off' }, check: discount(4000, 30, 'USD') },
  { id: 'T02 shoes 25% off', input: { text: 'Shoes were $80, now 25% off' }, check: discount(8000, 25, 'USD') },
  { id: 'T03 coat in pounds', input: { text: 'Winter coat £120 with 15% off' }, check: discount(12000, 15, 'GBP') },
  { id: 'T04 rice, two sizes', input: { text: '500 g rice for £2.50 or 1 kg for £4.20' }, check: compare([250, 500, 'g'], [420, 1, 'kg']) },
  { id: 'T05 multi-buy', input: { text: 'Yoghurt 3 for $5 or $1.89 each' }, check: compare([500, 3, 'item'], [189, 1, 'item']) },
  { id: 'T06 same product name', input: { text: '500g pasta for $2.00 or 1kg pasta for $3.50' }, check: compare([200, 500, 'g'], [350, 1, 'kg']) },
  { id: 'T07 olive oil, ml and l', input: { text: 'Olive oil 750 ml €6.75 vs 1 l €8.20' }, check: compare([675, 750, 'ml'], [820, 1, 'l']) },
  { id: 'T08 basket with budget', input: { text: 'Coffee $3.50, sandwich $6.25. I have $25.' }, check: total(975, 2, 2500) },
  { id: 'T09 basket, no budget', input: { text: 'Milk 1.89, bread 2.50, eggs 3.99' }, check: total(838, 3) },
  { id: 'T10 train with time now', input: { text: 'Train leaves at 5:45 pm, it is 4:10 pm now' }, check: time('5:45 pm', '4:10 pm') },
  { id: 'T11 bus, 24-hour', input: { text: 'Bus departs 15:30' }, check: time('15:30') },
  { id: 'T12 appointment', input: { text: 'Dentist appointment at 9:15 am' }, check: time('9:15 am') },
  { id: 'T13 electric bill', input: { text: 'Electric bill: amount due $84.20 by 28 November 2026' }, check: bill(8420, '2026-11-28', 'USD') },
  { id: 'T14 water bill', input: { text: 'Your water bill of £42.10 is due on 3 December 2026' }, check: bill(4210, '2026-12-03', 'GBP') },
  { id: 'T15 rent in rupees', input: { text: 'Rent ₹18,500 due 1 Dec 2026' }, check: bill(1850000, '2026-12-01', 'INR') },
  { id: 'T16 nothing to read', input: { text: 'Hello, how are you today?' }, check: nothing },
  { id: 'P01 clean receipt (synthetic)', input: { image: receiptPng }, check: total(2669, 5, undefined, 2669) },
  { id: 'P02 tilted receipt with tax, card, change (synthetic)', input: { image: receiptMessyPng }, check: total(1540, 5, undefined, 1540) },
  { id: 'P03 sale tag (synthetic)', input: { image: saleTagPng }, check: discount(8000, 25) },
  { id: 'P04 two shelf labels (synthetic)', input: { image: shelfPng }, check: compare([250, 500, 'g'], [420, 1, 'kg']) },
  { id: 'P05 departure board (synthetic)', input: { image: departuresPng }, check: time('17:45') },
  { id: 'P06 electricity bill letter (synthetic)', input: { image: billPng }, check: bill(8420, '2026-11-28') },
]
