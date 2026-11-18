import { parseClock, parseMoney } from '../engine/engine'
import type { Reading } from '../engine/interpret'
import billPng from '../../test-images/bill.png'
import departuresPng from '../../test-images/departures.png'
import receiptMessyPng from '../../test-images/receipt-messy.png'
import receiptPng from '../../test-images/receipt.png'
import saleTagPng from '../../test-images/sale-tag.png'
import shelfPng from '../../test-images/shelf.png'
import realKitchener from '../../test-images/real/board-kitchener.jpg'
import realPaddington from '../../test-images/real/board-paddington.jpg'
import realPenzance from '../../test-images/real/board-penzance.jpg'
import realCuracao from '../../test-images/real/receipt-curacao.jpg'
import realItaly from '../../test-images/real/receipt-italy.jpg'
import realNetherlands from '../../test-images/real/receipt-netherlands.jpg'
import realPoland from '../../test-images/real/receipt-poland.jpg'
import realChicken from '../../test-images/real/shelf-chicken.jpg'
import realCola from '../../test-images/real/shelf-cola.jpg'
import realKleenex from '../../test-images/real/shelf-kleenex.jpg'
import blindSecaucus from '../../test-images/blind/board-secaucus.jpg'
import blindUkStation from '../../test-images/blind/board-uk-station.jpg'
import blindKorea from '../../test-images/blind/receipt-korea.jpg'
import blindNlCafe from '../../test-images/blind/receipt-nl-cafe.jpg'
import blindNlRestaurant from '../../test-images/blind/receipt-nl-restaurant.jpg'
import blindNlToys from '../../test-images/blind/receipt-nl-toys.jpg'
import blindSwiss from '../../test-images/blind/receipt-swiss-hotel.jpg'
import blindConsole from '../../test-images/blind/tag-console.jpg'
import blindGame from '../../test-images/blind/tag-game.jpg'
import blindShoes from '../../test-images/blind/tag-shoes.jpg'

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
/** A real receipt or price label: the lines must add up to the true amount (and match the printed total when there is one). */
function adds(sum: number, printed = true) {
  const got = (r: Extract<Reading, { kind: 'total' }>) => r.items.reduce((s, i) => s + (cents(i.amount) ?? 0), 0)
  return (r: Reading | null) => r?.kind !== 'total' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(got(r) === sum, `lines add to ${(got(r) / 100).toFixed(2)}`),
    ...(printed ? want(cents(r.printedTotal) === sum, `printed total ${r.printedTotal ?? 'missing'}`) : []),
    ...want(!r.unsure.includes('total.items'), 'flagged as not adding up'),
  ]
}
/** A real departure board: the departure time (any acceptable one) and the clock time shown on the board. */
function board(targets: string[], now: string) {
  const mins = (s?: string) => (s ? parseClock(s) : null)
  return (r: Reading | null) => r?.kind !== 'time' ? [`kind was ${r?.kind ?? 'nothing'}`] : [
    ...want(targets.some((t) => mins(t) === mins(r.target)), `target ${r.target}`),
    ...want(mins(r.now) === mins(now), `now ${r.now ?? 'missing'}`),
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
  // Real photographs from Wikimedia Commons (see test-images/real/SOURCES.md). Ground truth read by hand.
  { id: 'R01 receipt, Curacao, 2 lines', input: { image: realCuracao }, check: adds(724) },
  { id: 'R02 receipt, Italy, VAT printed as included', input: { image: realItaly }, check: adds(1185) },
  { id: 'R03 receipt, Poland, with a minus discount line', input: { image: realPoland }, check: adds(827) },
  { id: 'R04 receipt, Netherlands, creased, on fabric', input: { image: realNetherlands }, check: adds(1421) },
  { id: 'R05 shelf label, Sydney, "was $16" next to $11', input: { image: realKleenex }, check: (r) => {
    // Right either as the single current price, or as a reduction from 16 that leaves 11 to pay.
    if (r?.kind === 'discount') {
      const pay = r.now ? cents(r.now) : Math.round((cents(r.price) ?? 0) * (1 - Number(r.percentOff) / 100))
      return want(cents(r.price) === 1600 && pay === 1100, `was ${r.price || '?'}, pays ${pay ?? '?'}`)
    }
    return adds(1100, false)(r)
  } },
  { id: 'R06 shelf label, France, split price 2.09', input: { image: realCola }, check: adds(209, false) },
  { id: 'R07 shelf label, Moscow, small label under product', input: { image: realChicken }, check: adds(41999, false) },
  { id: 'R08 platform screen, Ontario, two departure times', input: { image: realKitchener }, check: board(['11:05', '11:10'], '10:54') },
  { id: 'R09 platform sign, Penzance, at night', input: { image: realPenzance }, check: board(['23:45'], '23:10') },
  { id: 'R10 platform sign, Paddington, two trains listed', input: { image: realPaddington }, check: board(['21:45'], '21:14') },
  // BLIND SET. These ten photographs were chosen and their answers written down AFTER the reading
  // code and prompt were frozen (commit 813b685), and nothing was changed in response to the results.
  { id: 'B01 price sign with a gift-card offer, 59.99', input: { image: blindGame }, check: adds(5999, false) },
  { id: 'B02 price sign, 399.99', input: { image: blindConsole }, check: adds(39999, false) },
  { id: 'B03 handwritten-style price card, 20 euro', input: { image: blindShoes }, check: adds(2000, false) },
  { id: 'B04 departures screen, five trains, clock 6:51', input: { image: blindSecaucus }, check: board(['6:46', '6:49', '6:51', '6:55', '6:56'], '6:51') },
  { id: 'B05 station departure screens, clock 07:02', input: { image: blindUkStation }, check: board(['07:01', '07:03', '07:06', '07:07', '07:10', '07:11', '07:12', '07:15', '07:18', '07:20', '07:23', '07:26', '07:29', '07:32'], '07:02') },
  { id: 'B06 restaurant receipt, Switzerland, 4 lines', input: { image: blindSwiss }, check: adds(5450) },
  { id: 'B07 card slip showing only a total, 29.65', input: { image: blindNlRestaurant }, check: adds(2965, false) },
  { id: 'B08 toy shop receipt, "14% off, from 3.95 for 3.40"', input: { image: blindNlToys }, check: (r) => {
    // Right either as the price paid, or as a reduction from 3.95 that leaves 3.40.
    if (r?.kind === 'discount') {
      const pay = r.now ? cents(r.now) : Math.round((cents(r.price) ?? 0) * (1 - Number(r.percentOff) / 100))
      return want(cents(r.price) === 395 && pay === 340, `was ${r.price || '?'}, pays ${pay ?? '?'}`)
    }
    return adds(340, false)(r)
  } },
  { id: 'B09 restaurant receipt, Korea, 5 lines, tax shown as included', input: { image: blindKorea }, check: adds(7600000) },
  { id: 'B10 card slip showing only a total, 15.20', input: { image: blindNlCafe }, check: adds(1520, false) },
]
