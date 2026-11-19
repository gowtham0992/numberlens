import { describe, expect, it } from 'vitest'
import {
  bestAnchor, cashPlan, compare, daysBetween, discount, formatDuration, friendlyCount, normaliseUnit,
  parseClock, parseDate, parseMoney, resolveClock, shareWords, timeUntil, total, type Anchor,
} from './engine'
import { toReading } from './interpret'
import { applyReading, emptyDraft, tell } from '../lib/draft'

const TODAY = { y: 2026, m: 11, d: 16 }

describe('parseMoney', () => {
  it.each([
    ['£12.50', 1250], ['12,50 €', 1250], ['$1,299', 129900], ['1.299,00', 129900],
    ['40', 4000], ['0.5', 50], ['$3', 300], ['1,234.5', 123450], ['2-pack $5.00', 500], ['USD 7.25', 725],
  ])('%s -> %d', (input, cents) => expect(parseMoney(input)).toBe(cents))
  it('rejects text with no digits', () => expect(parseMoney('free')).toBeNull())
  it('refuses two bare numbers instead of guessing', () => expect(parseMoney('3 for 5')).toBeNull())
  it('keeps the minus sign so callers can reject it', () => expect(parseMoney('-$5.00')).toBe(-500))
  it('avoids float drift', () => expect(parseMoney(19.99)).toBe(1999))
})

describe('discount', () => {
  it('30% off 40.00 is 28.00', () => {
    expect(discount(4000, 30)).toMatchObject({ save: 1200, pay: 2800, payShare: 0.7 })
  })
  it('rounds to the cent and save + pay always equals price', () => {
    const r = discount(1999, 15)
    expect(r.save).toBe(300)
    expect(r.save + r.pay).toBe(1999)
  })
  it('clamps silly percentages', () => {
    expect(discount(1000, 150).pay).toBe(0)
    expect(discount(1000, -5).pay).toBe(1000)
  })
})

describe('compare', () => {
  it('prices both options for the bigger pack’s amount', () => {
    const r = compare(
      { label: 'Small', price: 250, quantity: 500, unit: 'g' },
      { label: 'Big', price: 420, quantity: 1, unit: 'kg' },
    )
    expect(r).toMatchObject({ comparable: true, cheaper: 'b', costForSame: [500, 420], sameLabel: '1 kg', saving: 80, packs: [2, 1], sizes: ['500 g', '1 kg'] })
  })
  it('handles multi-buy deals: 3 for 5.00 against 1.89 each', () => {
    const r = compare(
      { label: '3 pack', price: 500, quantity: 3, unit: 'item' },
      { label: 'Single', price: 189, quantity: 1, unit: 'each' },
    )
    expect(r).toMatchObject({ cheaper: 'a', costForSame: [500, 567], sameLabel: '3 items', saving: 67 })
  })
  it('refuses to compare grams with litres', () => {
    const r = compare({ label: 'A', price: 100, quantity: 1, unit: 'kg' }, { label: 'B', price: 100, quantity: 1, unit: 'l' })
    expect(r).toMatchObject({ comparable: false, reason: 'units' })
  })
  it('refuses negative or zero prices instead of calling them the same', () => {
    const r = compare({ label: 'A', price: -250, quantity: 500, unit: 'g' }, { label: 'B', price: 350, quantity: 1, unit: 'kg' })
    expect(r).toMatchObject({ comparable: false, reason: 'numbers' })
  })
  it('calls near-identical prices the same', () => {
    const r = compare({ label: 'A', price: 1000, quantity: 10, unit: 'items' }, { label: 'B', price: 1005, quantity: 10, unit: 'items' })
    expect(r.cheaper).toBe('same')
  })
  it('understands unit spellings', () => {
    expect(normaliseUnit('fl. oz.').base).toBe('ml')
    expect(normaliseUnit('Litres').base).toBe('ml')
    expect(normaliseUnit('lbs').base).toBe('g')
    expect(normaliseUnit('each').base).toBe('item')
  })
})

describe('total', () => {
  const items = [{ label: 'Milk', amount: 189 }, { label: 'Bread', amount: 250 }, { label: 'Eggs', amount: 399 }]
  it('adds up', () => expect(total(items).total).toBe(838))
  it('says how much change', () => expect(total(items, 1000)).toMatchObject({ enough: true, difference: 162 }))
  it('says how much short', () => expect(total(items, 500)).toMatchObject({ enough: false, difference: 338 }))
  it('adds tax at the till', () => expect(total(items, undefined, 8)).toMatchObject({ subtotal: 838, tax: 67, total: 905 }))
})

describe('cashPlan', () => {
  const values = (ps: { value: number }[]) => ps.map((p) => p.value)
  it('pays 8.38 with one ten and lists the change', () => {
    const plan = cashPlan(838, 'USD')!
    expect(values(plan.give)).toEqual([1000])
    expect(plan.backTotal).toBe(162)
    expect(values(plan.back)).toEqual([100, 25, 25, 10, 1, 1])
  })
  it('uses the fewest notes for a bigger total', () => {
    expect(values(cashPlan(2669, 'USD')!.give)).toEqual([2000, 1000])
  })
  it('gives exact notes when the total is a round amount', () => {
    const plan = cashPlan(2000, 'GBP')!
    expect(values(plan.give)).toEqual([2000])
    expect(plan.back).toEqual([])
  })
  it('rounds the amount to the smallest coin, as a till does', () => {
    expect(cashPlan(838, 'CAD')!.backTotal).toBe(160)
    const plan = cashPlan(1002, 'CAD')!
    expect(values(plan.give)).toEqual([1000])
    expect(plan.back).toEqual([])
  })
  it('still has a plan for a very large total', () => {
    const plan = cashPlan(2050000, 'INR')!
    expect(plan.give.reduce((s, p) => s + p.value, 0)).toBeGreaterThanOrEqual(2050000)
    expect(plan.backTotal).toBeLessThan(50000)
  })
  it('has nothing to say for a currency it has no table for', () => expect(cashPlan(838, 'CHF')).toBeNull())
})

describe('time', () => {
  it.each([['14:05', 845], ['2:05 pm', 845], ['9am', 540], ['12am', 0], ['12:30 pm', 750], ['23.59', 1439]])(
    '%s -> %d', (s, m) => expect(parseClock(s)).toBe(m))
  it('ignores the seconds a station clock shows', () => expect(parseClock('10:54:30')).toBe(654))
  it('reads "6 51" as 6:51', () => expect(parseClock('6 51')).toBe(411))
  it('ignores seconds written with a dot, as one station clock was read', () => expect(parseClock('21:14.27')).toBe(1274))
  it.each(['25:00', '13pm', '9:75', 'noonish', '14:05 pm'])('rejects %s', (s) => expect(parseClock(s)).toBeNull())
  it('counts minutes until', () => {
    expect(timeUntil(845, 930)).toMatchObject({ minutes: 85, hours: 1, restMinutes: 25, tomorrow: false })
  })
  it('wraps past midnight', () => expect(timeUntil(1380, 30)).toMatchObject({ minutes: 90, tomorrow: true }))
  it('flags a time that went by a few minutes ago as missed', () => {
    expect(timeUntil(935, 930)).toMatchObject({ tomorrow: true, missedBy: 5 })
  })
  it('flags a time just before midnight, seen just after it, as missed', () => {
    expect(timeUntil(10, 1435)).toMatchObject({ missedBy: 15, minutes: 1425 })
  })
  it('does not call a time many hours ago "just missed"', () => {
    expect(timeUntil(1200, 480).missedBy).toBeUndefined()
  })
  it('reads a bare "3:30" in the afternoon as 3:30 pm', () => expect(resolveClock('3:30', 845)).toBe(930))
  it('reads a bare "3:30" just after 3:30 pm as the one just missed', () => expect(resolveClock('3:30', 935)).toBe(930))
  it('reads a bare "9:15" at 9 in the evening as tonight', () => expect(resolveClock('9:15', 1260)).toBe(1275))
  it('reads a bare "9:15" at 11 at night as tomorrow morning', () => expect(resolveClock('9:15', 1380)).toBe(555))
  it('leaves marked and 24-hour times alone', () => {
    expect(resolveClock('3:30 am', 845)).toBe(210)
    expect(resolveClock('15:30', 845)).toBe(930)
    expect(resolveClock('09:15', 1260)).toBe(555)
  })
  it('formats durations in words', () => {
    expect(formatDuration(85)).toBe('1 hour 25 minutes')
    expect(formatDuration(60)).toBe('1 hour')
    expect(formatDuration(1)).toBe('1 minute')
  })
})

describe('dates', () => {
  it.each([
    ['2026-11-28', { y: 2026, m: 11, d: 28 }], ['28 Nov 2026', { y: 2026, m: 11, d: 28 }],
    ['November 28, 2026', { y: 2026, m: 11, d: 28 }], ['28th November', { y: 2026, m: 11, d: 28 }],
    ['5 Jan', { y: 2027, m: 1, d: 5 }], ['28/11/2026', { y: 2026, m: 11, d: 28 }], ['11/28/2026', { y: 2026, m: 11, d: 28 }],
  ])('%s', (s, ymd) => expect(parseDate(s, TODAY)).toEqual(ymd))
  it('refuses a numeric date that could be read two ways', () => expect(parseDate('03/04/2026', TODAY)).toBeNull())
  it('keeps a year-less date that passed five weeks ago in this year: it is overdue', () => expect(parseDate('10 Oct', TODAY)).toEqual({ y: 2026, m: 10, d: 10 }))
  it('refuses a date that does not exist', () => expect(parseDate('2026-02-30', TODAY)).toBeNull())
  it('counts whole days', () => {
    expect(daysBetween(TODAY, { y: 2026, m: 11, d: 28 })).toBe(12)
    expect(daysBetween(TODAY, { y: 2026, m: 11, d: 13 })).toBe(-3)
  })
})

describe('anchors', () => {
  const anchors: Anchor[] = [
    { id: 'hour', label: 'an hour of your work', plural: 'hours of your work', amount: 1500 },
    { id: 'shop', label: 'a week of groceries', plural: 'weeks of groceries', amount: 8000 },
    { id: 'coffee', label: 'a coffee', plural: 'coffees', amount: 400 },
  ]
  it('snaps to halves then wholes, never zero', () => {
    expect(friendlyCount(0.1)).toBe(0.25)
    expect(friendlyCount(1.2)).toBe(1)
    expect(friendlyCount(2.4)).toBe(2.5)
    expect(friendlyCount(7.4)).toBe(7)
  })
  it('picks the anchor that gives a small, picturable count', () => {
    expect(bestAnchor(8400, anchors)?.phrase).toBe('about a week of groceries')
    expect(bestAnchor(3000, anchors)?.phrase).toBe('2 hours of your work')
    expect(bestAnchor(1200, anchors)?.phrase).toBe('3 coffees')
  })
  it('returns null with nothing to compare against', () => expect(bestAnchor(1000, [])).toBeNull())
  it('does not call a 1% or 2% saving "a tenth", or 95% "all"', () => {
    expect(shareWords(0.01)).toBe('only a little')
    expect(shareWords(0.02)).toBe('only a little')
    expect(shareWords(0.95)).toBe('nearly all')
    expect(shareWords(0.1)).toBe('a tenth')
  })
  it('names shares in words', () => {
    expect(shareWords(0.25)).toBe('a quarter')
    expect(shareWords(0.3)).toBe('about a third')
    expect(shareWords(0.5)).toBe('half')
  })
})

describe('toReading: the model is an unreliable reader', () => {
  const read = (o: object) => toReading(JSON.stringify(o), TODAY)

  it('reads a discount', () => {
    expect(read({ kind: 'discount', currency: 'USD', label: 'Jacket', price: '40', percentOff: 30 }))
      .toMatchObject({ kind: 'discount', currency: 'USD', price: '40', percentOff: '30', unsure: [] })
  })
  it('keeps both prices when a label says "was 16, now 11"', () => {
    expect(read({ kind: 'discount', currency: 'USD', price: '16', percentOff: 0, salePrice: '11' }))
      .toMatchObject({ kind: 'discount', price: '16', percentOff: '', now: '11', unsure: [] })
  })
  it('marks a missing percent as unsure instead of dropping the whole read', () => {
    expect(read({ kind: 'discount', price: '40', targetTime: '30% off' }))
      .toMatchObject({ kind: 'discount', price: '40', percentOff: '', unsure: ['discount.percentOff'] })
  })
  it('never invents a quantity or unit for a comparison', () => {
    const r = read({ kind: 'compare', items: [{ label: 'Small bag', amount: '2.50' }, { label: 'Big bag', amount: '4.20', quantity: 1, unit: 'kg' }] })
    expect(r).toMatchObject({ kind: 'compare', a: { quantity: '', unit: '' } })
    expect(r?.unsure).toEqual(['compare.a.quantity', 'compare.a.unit'])
  })
  it('tells two options with the same name apart', () => {
    const r = read({ kind: 'compare', items: [
      { label: 'pasta', amount: '2.00', quantity: 500, unit: 'g' }, { label: 'pasta', amount: '3.50', quantity: 1, unit: 'kg' }] })
    expect(r).toMatchObject({ a: { label: '500 g pasta' }, b: { label: '1 kg pasta' } })
  })
  it('keeps the money in hand and does not default the currency', () => {
    const r = read({ kind: 'total', items: [{ label: 'Coffee', amount: '3.50' }, { label: 'Sandwich', amount: '6.25' }], moneyInHand: '25' })
    expect(r).toMatchObject({ kind: 'total', have: '25' })
    expect(r?.currency).toBeUndefined()
  })
  it('drops total, card and change lines but keeps tax', () => {
    const r = read({ kind: 'total', printedTotal: '$11.07', items: [
      { label: 'Milk', amount: '3.49' }, { label: 'Bread', amount: '6.76' }, { label: 'Sales tax', amount: '0.82' },
      { label: 'Subtotal', amount: '10.25' }, { label: 'Grand Total', amount: '11.07' }, { label: 'Total Due', amount: '11.07' },
      { label: 'VISA ****1234', amount: '11.07' }, { label: 'Amount Tendered', amount: '20.00' }, { label: 'Change', amount: '8.93' }] })
    expect(r).toMatchObject({ kind: 'total', printedTotal: '11.07', unsure: [] })
    expect(r?.kind === 'total' && r.items.map((i) => i.label)).toEqual(['Milk', 'Bread', 'Sales tax'])
  })
  it('flags lines that do not add up to the printed total', () => {
    const r = read({ kind: 'total', printedTotal: '26.69', items: [{ label: 'Milk', amount: '3.49' }, { label: 'Eggs', amount: '5.10' }] })
    expect(r?.unsure).toEqual(['total.items'])
  })
  it('keeps a minus discount line, so the lines match the printed total', () => {
    const r = read({ kind: 'total', printedTotal: '8,27', items: [
      { label: 'Chleb', amount: '1,99' }, { label: 'Ser', amount: '3,29' }, { label: 'Poledw', amount: '4,99' }, { label: 'Rabat', amount: '-2,00' }] })
    expect(r).toMatchObject({ kind: 'total', unsure: [] })
    expect(r?.kind === 'total' && r.items.map((i) => i.amount)).toEqual(['1.99', '3.29', '4.99', '-2'])
  })
  it('drops a tax line when the receipt prints tax as already included', () => {
    const r = read({ kind: 'total', printedTotal: '14,21', items: [
      { label: 'Olijfolie', amount: '3,99' }, { label: 'Pompoenpit', amount: '1,99' }, { label: 'Pompoenpitten', amount: '1,99' },
      { label: 'Biskuvi', amount: '2,49' }, { label: 'Brood', amount: '3,75' }, { label: 'BTW Bedrag', amount: '1,17' }] })
    expect(r?.unsure).toEqual([])
    expect(r?.kind === 'total' && r.items.length).toBe(5)
  })
  it('drops a "5 x 0,75" working-out line that a model listed as an extra item', () => {
    const r = read({ kind: 'total', printedTotal: '14,21', items: [
      { label: 'MIRAS OLIJFOLIE', amount: '3,99' }, { label: 'POMPOENPIT', amount: '1,99' }, { label: 'POMPOENPITTEN', amount: '1,99' },
      { label: 'BISKUVI', amount: '2,49' }, { label: 'BROOD SIMIT', amount: '3,75' }, { label: '5 x 0,75', amount: '3,75' }] })
    expect(r?.unsure).toEqual([])
    expect(r?.kind === 'total' && r.items.length).toBe(5)
  })
  it('treats a card slip that prints only a total as one thing bought', () => {
    expect(read({ kind: 'total', currency: 'EUR', items: [], printedTotal: '29,65' }))
      .toMatchObject({ kind: 'total', items: [{ label: 'Total', amount: '29.65' }], unsure: [] })
  })
  it('keeps the leading lines that add up, whatever language the tax lines are in', () => {
    const r = read({ kind: 'total', currency: 'KRW', printedTotal: '76,000', items: [
      { label: 'a', amount: '29,000' }, { label: 'b', amount: '14,000' }, { label: 'c', amount: '13,000' }, { label: 'd', amount: '14,000' },
      { label: 'e', amount: '6,000' }, { label: '부가세 과세물품가액', amount: '69,094' }, { label: '부가세', amount: '6,906' }] })
    expect(r?.unsure).toEqual([])
    expect(r?.kind === 'total' && r.items.length).toBe(5)
  })
  it('does not drop a real item just to make the lines agree with the printed total', () => {
    const r = read({ kind: 'total', printedTotal: '20.00', items: [{ label: 'Shirt', amount: '15.00' }, { label: 'Socks', amount: '5.00' }, { label: 'Hat', amount: '10.00' }] })
    expect(r?.unsure).toEqual(['total.items'])
    expect(r?.kind === 'total' && r.items.length).toBe(3)
  })
  it('keeps the items when the lines after them start by restating the total (a Polish receipt)', () => {
    const r = read({ kind: 'total', printedTotal: '8,27', items: [
      { label: 'Chleb', amount: '1,99' }, { label: 'Ser', amount: '3,29' }, { label: 'Poledw', amount: '4,99' }, { label: 'Rabat', amount: '-2,00' },
      { label: 'SPRZEDAZ OPODATKOWANA C', amount: '8,27' }, { label: 'PTU C 5,00 %', amount: '0,39' }, { label: 'SUMA PTU', amount: '0,39' }] })
    expect(r?.unsure).toEqual([])
    expect(r?.kind === 'total' && r.items.length).toBe(4)
  })
  it('never drops a single leftover line: it could be a real item', () => {
    const r = read({ kind: 'total', printedTotal: '10.00', items: [{ label: 'Item A', amount: '10.00' }, { label: 'Item B', amount: '10.00' }] })
    expect(r?.unsure).toEqual(['total.items'])
    expect(r?.kind === 'total' && r.items.length).toBe(2)
  })
  it('flags a departure photo where the clock and the departure came out the same', () => {
    expect(toReading(JSON.stringify({ kind: 'time', targetTime: '07:02', nowTime: '07:02' }), TODAY, 'photo')?.unsure).toEqual(['time.target', 'time.now'])
  })
  it('flags a departure photo with no clock on it, since the wait would use this device’s clock', () => {
    expect(toReading(JSON.stringify({ kind: 'time', targetTime: '21:45' }), TODAY, 'photo')?.unsure).toEqual(['time.now'])
    expect(toReading(JSON.stringify({ kind: 'time', targetTime: '21:45' }), TODAY, 'text')?.unsure).toEqual([])
  })
  it('does not mistake a per-litre price on a shelf label for a receipt total', () => {
    const r = read({ kind: 'total', currency: 'EUR', items: [{ label: 'Cola 1.5 L', amount: '2.09' }], printedTotal: '1.393/l' })
    expect(r).toMatchObject({ kind: 'total', unsure: [] })
    expect(r?.kind === 'total' && r.printedTotal).toBeUndefined()
  })
  it('trusts neither figure when a label’s percent and its new price disagree', () => {
    expect(read({ kind: 'discount', price: '40', percentOff: 30, salePrice: '35' }))
      .toMatchObject({ percentOff: '', now: '', unsure: ['discount.percentOff', 'discount.now'] })
    expect(read({ kind: 'discount', price: '40', percentOff: 30, salePrice: '28' })).toMatchObject({ percentOff: '30', now: '', unsure: [] })
  })
  it('does not treat two leftover lines as a restated total: the second could be a real item', () => {
    const r = read({ kind: 'total', printedTotal: '10.00', items: [{ label: 'A', amount: '10.00' }, { label: 'B', amount: '10.00' }, { label: 'Tax', amount: '1.00' }] })
    expect(r?.unsure).toEqual(['total.items'])
  })
  it('falls back to the printed total, flagged, when the lines read add up to nothing usable', () => {
    // An online order page, read on a Pixel: the product price was missed, only discount and fees read.
    const r = read({ kind: 'total', currency: 'USD', label: 'Air fryer', printedTotal: '16.39', items: [
      { label: 'Item Total', amount: '16.39' }, { label: 'Discounts', amount: '-75.00' }, { label: 'Shipping', amount: 'FREE' },
      { label: 'Sales Tax, Fees & Surcharges', amount: '1.16' }, { label: 'Retail Delivery Fee', amount: '0.28' }] })
    expect(r).toMatchObject({ kind: 'total', items: [{ label: 'Air fryer', amount: '16.39' }], unsure: ['total.items'] })
  })
  it('keeps a stated current time', () => {
    expect(read({ kind: 'time', label: 'Train', targetTime: '5:45 pm', nowTime: '4:10 pm' }))
      .toMatchObject({ kind: 'time', target: '5:45 pm', now: '4:10 pm' })
  })
  it('reads a bill and normalises the due date', () => {
    expect(read({ kind: 'bill', label: 'Electric', currency: '$', amountDue: '$84.20', dueDate: '28 November 2026' }))
      .toMatchObject({ kind: 'bill', currency: 'USD', amount: '84.20', due: '2026-11-28', unsure: [] })
  })
  it('refuses an ambiguous or implausible due date rather than guessing', () => {
    expect(read({ kind: 'bill', amountDue: '50', dueDate: '03/04/2026' })).toMatchObject({ due: '', unsure: ['bill.due'] })
    expect(read({ kind: 'bill', amountDue: '50', dueDate: '2031-01-01' })).toMatchObject({ due: '', unsure: ['bill.due'] })
  })
  it('rejects negative amounts, nonsense and "none"', () => {
    expect(read({ kind: 'discount', price: '-40', percentOff: 250 })).toBeNull()
    expect(read({ kind: 'none' })).toBeNull()
    expect(toReading('not json', TODAY)).toBeNull()
  })
})

describe('tell: the answer in words', () => {
  const anchors: Anchor[] = []
  it('uses both prices exactly for "was 30,000, now 10,000"', () => {
    const d = emptyDraft()
    d.discount = { label: 'Car', price: '30,000', percentOff: '', now: '10,000' }
    expect(tell('discount', d, anchors, TODAY).told!.headline).toBe('You pay $10,000')
  })
  it('accepts a quantity typed as 1,000', () => {
    const d = emptyDraft()
    d.compare = { a: { label: 'A', price: '2', quantity: '1,000', unit: 'g' }, b: { label: 'B', price: '3', quantity: '2', unit: 'kg' } }
    expect(tell('compare', d, anchors, TODAY).told!.headline).toBe('B is cheaper')
  })
  it('never guesses a missing unit', () => {
    const d = emptyDraft()
    d.compare = { a: { label: 'A', price: '5', quantity: '3', unit: '' }, b: { label: 'B', price: '1.89', quantity: '1', unit: 'item' } }
    const out = tell('compare', d, anchors, TODAY)
    expect(out.told).toBeNull()
    expect(out.need).toContain('unit')
  })
  it('does not carry "what you usually pay" from one bill to the next', () => {
    const d = emptyDraft()
    d.bill = { label: 'Electricity', amount: '84.20', due: '2026-11-28', usual: '67', minimum: '' }
    const next = applyReading(d, { kind: 'bill', label: 'Rent', amount: '18500', due: '2026-12-01', minimum: '', unsure: [], currency: 'INR' })
    expect(next.bill.usual).toBe('')
  })
  it('says "times as much", not "about double", for a bill many times the usual', () => {
    const d = emptyDraft()
    d.bill = { label: '', amount: '670', due: '2026-11-28', usual: '67', minimum: '' }
    expect(tell('bill', d, anchors, TODAY).told!.notes[0].text).toContain('about 10 times as much')
  })
  it('adds a new read to the basket when asked, and drops the old receipt total', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Milk', amount: '1.89' }], have: '10', taxPercent: '', printedTotal: '1.89' }
    const next = applyReading(d, { kind: 'total', items: [{ label: 'Bread', amount: '2.50' }], unsure: [] }, true)
    expect(next.total.items.length).toBe(2)
    expect(next.total).toMatchObject({ have: '10', printedTotal: '' })
  })
  it('rejects a negative price with a message on that field', () => {
    const d = emptyDraft()
    d.compare = { a: { label: 'A', price: '-2.50', quantity: '500', unit: 'g' }, b: { label: 'B', price: '3.50', quantity: '1', unit: 'kg' } }
    const out = tell('compare', d, anchors, TODAY)
    expect(out.told).toBeNull()
    expect(out.problems['compare.a.price']).toBeTruthy()
  })
  it('says what is still needed when a box is empty', () => {
    expect(tell('discount', emptyDraft(), anchors, TODAY).need).toBe('Add the price on the tag.')
  })
  it('warns about a bus that left five minutes ago instead of saying 23 hours', () => {
    const d = emptyDraft()
    d.time = { label: 'The bus', now: '3:35 pm', target: '3:30 pm' }
    const told = tell('time', d, anchors, TODAY).told!
    expect(told.headline).toBe('That was 5 minutes ago')
    expect(told.tone).toBe('warn')
  })
  it('counts the days to a bill and compares it to usual', () => {
    const d = emptyDraft()
    d.bill = { label: 'Electricity', amount: '84.20', due: '2026-11-28', usual: '67', minimum: '' }
    const told = tell('bill', d, anchors, TODAY).told!
    expect(told.headline).toBe('Pay $84.20 in 12 days')
    expect(told.notes[0].text).toContain('$17.20 more than your usual $67')
  })
  it('applies a typed tax rate even when the list came from a receipt', () => {
    const d = emptyDraft()
    // Typing a tax rate clears the printed total in the editor; with none, the tax is simply added.
    d.total = { items: [{ label: 'Milk', amount: '10.00' }], have: '', taxPercent: '10', printedTotal: '' }
    expect(tell('total', d, anchors, TODAY).told!.headline).toBe('It comes to $11')
  })
  it('takes exactly the price of a set-aside item off a receipt whose lines disagree with its total', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Coffee', amount: '5.00', off: true }, { label: 'Cake', amount: '15.00' }], have: '', taxPercent: '', printedTotal: '100.00' }
    expect(tell('total', d, anchors, TODAY).told!.headline).toBe('It comes to $95')
  })
  it('keeps the basket on screen when everything is set aside, so things can be tapped back', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Milk', amount: '1.89', off: true }, { label: 'Bread', amount: '2.50', off: true }], have: '10', taxPercent: '', printedTotal: '' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.headline).toBe('Nothing left in the basket')
    expect(told.answer.kind === 'total' && told.answer.lines.length).toBe(2)
  })
  it('never makes the total go UP when an item is set aside on a receipt whose lines disagree', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'A', amount: '10.00', off: true }, { label: 'B', amount: '10.00' }], have: '', taxPercent: '', printedTotal: '8.00' }
    expect(tell('total', d, anchors, TODAY).told!.headline).toBe('It comes to $4')
  })
  it('leaves a flagged time blank instead of quietly using this device’s clock', () => {
    const next = applyReading(emptyDraft(), { kind: 'time', label: 'Platform 1', target: '21:14', unsure: ['time.now'] })
    expect(next.time.now).toBe('')
    expect(tell('time', next, anchors, TODAY).told).toBeNull()
  })
  it('prints yen with no decimals', () => {
    const d = emptyDraft('JPY')
    d.discount = { label: '', price: '150', percentOff: '15', now: '' }
    expect(tell('discount', d, anchors, TODAY).told!.headline).not.toContain('.')
  })
  it('says when a bill is late', () => {
    const d = emptyDraft()
    d.bill = { label: '', amount: '50', due: '2026-11-13', usual: '', minimum: '' }
    expect(tell('bill', d, anchors, TODAY).told).toMatchObject({ headline: '$50 was due 3 days ago', tone: 'warn' })
  })
  it('checks the lines against the receipt’s printed total', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Milk', amount: '3.49' }, { label: 'Eggs', amount: '5.10' }], have: '', taxPercent: '', printedTotal: '26.69' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.notes[0]).toMatchObject({ tone: 'warn' })
    // The receipt's own total is what was charged, so that is the answer.
    expect(told.headline).toBe('It comes to $26.69')
  })
})
