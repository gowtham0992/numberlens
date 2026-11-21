import { describe, expect, it } from 'vitest'
import {
  bestAnchor, cashPlan, compare, dateFromText, daysBetween, discount, formatDuration, friendlyCount, normaliseUnit,
  formatClock, parseClock, parseDate, parseMinutes, parseMoney, resolveClock, share, shareWords, sharingFromText, timeUntil, total, type Anchor,
} from './engine'
import { toReading } from './interpret'
import { applyReading, applySharing, applyTypedDate, emptyDraft, tell } from '../lib/draft'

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
    expect(read({ kind: 'total', currency: 'EUR', items: [], printedTotal: '29,65', people: '', tipPercent: '' }))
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
    const r = read({ kind: 'total', currency: 'EUR', items: [{ label: 'Cola 1.5 L', amount: '2.09' }], printedTotal: '1.393/l', people: '', tipPercent: '' })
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
    d.total = { items: [{ label: 'Milk', amount: '1.89' }], have: '10', taxPercent: '', printedTotal: '1.89', people: '', tipPercent: '' }
    const next = applyReading(d, { kind: 'total', items: [{ label: 'Bread', amount: '2.50' }], unsure: [] }, true)
    expect(next.total.items.length).toBe(2)
    expect(next.total).toMatchObject({ have: '10', printedTotal: '', people: '', tipPercent: '' })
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
    d.time = { label: 'The bus', now: '3:35 pm', target: '3:30 pm', travel: '' }
    const told = tell('time', d, anchors, TODAY).told!
    expect(told.headline).toBe('That was 5 minutes ago')
    expect(told.tone).toBe('warn')
  })
  it('works back from a departure to when to leave', () => {
    const d = emptyDraft()
    d.time = { label: 'The bus', now: '2:05 pm', target: '3:30 pm', travel: '20' }
    const told = tell('time', d, anchors, TODAY).told!
    expect(told.headline).toBe('Leave by 3:10 pm')
    expect(told.detail).toBe('That is in 1 hour 5 minutes. The bus is at 3:30 pm, and getting there takes you 20 minutes.')
    expect(told.answer).toMatchObject({ kind: 'time', travel: 20, leave: 15 * 60 + 10 })
  })
  it('says how late you would be when getting there takes longer than the wait', () => {
    const d = emptyDraft()
    d.time = { label: '', now: '3:20 pm', target: '3:30 pm', travel: '25 min' }
    const told = tell('time', d, anchors, TODAY).told!
    expect(told.headline).toBe('You would be 15 minutes late')
    expect(told.tone).toBe('warn')
    expect(told.answer).toMatchObject({ kind: 'time', travel: 25 })
    expect((told.answer as { leave?: number }).leave).toBeUndefined()
  })
  it('starts the sentence with a capital when the name read was lower case', () => {
    const d = emptyDraft()
    d.time = { label: 'bus', now: '12:12 am', target: '1:30 am', travel: '20' }
    expect(tell('time', d, anchors, TODAY).told!.detail).toBe('That is in 58 minutes. Bus is at 1:30 am, and getting there takes you 20 minutes.')
  })
  it('says leave now when there is no time to spare, and works across midnight', () => {
    const d = emptyDraft()
    d.time = { label: '', now: '3:00 pm', target: '3:30 pm', travel: '30' }
    expect(tell('time', d, anchors, TODAY).told!.headline).toBe('Leave now')
    d.time = { label: 'The night bus', now: '11:40 pm', target: '12:30 am', travel: '20' }
    expect(tell('time', d, anchors, TODAY).told!.headline).toBe('Leave by 12:10 am')
  })
  it('flags a travel time it cannot read, and still answers without it', () => {
    const d = emptyDraft()
    d.time = { label: '', now: '2:05 pm', target: '3:30 pm', travel: 'a while' }
    const out = tell('time', d, anchors, TODAY)
    expect(out.problems['time.travel']).toBeTruthy()
    expect(out.told!.headline).toBe('1 hour 25 minutes')
  })
  it('names midday and midnight instead of 12:00 pm and 12:00 am, and reads them back', () => {
    expect(formatClock(720)).toBe('midday')
    expect(formatClock(0)).toBe('midnight')
    expect(formatClock(725)).toBe('12:05 pm')
    expect(parseClock('midday')).toBe(720)
    expect(parseClock('12 noon')).toBe(720)
    expect(parseClock('midnight')).toBe(0)
    // "midday" must never be taken for midnight because midnight happens to be nearer.
    expect(resolveClock('midday', 23 * 60 + 50)).toBe(720)
  })
  it.each([['20', 20], ['20 min', 20], ['1 hour 30', 90], ['1h30', 90], ['1:15', 75], ['2 hours', 120], ['1.5 hours', 90], ['1 hour and 5 minutes', 65]])('reads "%s" as %i minutes', (text, minutes) => {
    expect(parseMinutes(text)).toBe(minutes)
  })
  it.each(['', 'soon', '1:75', '-5', '1:', '1:5'])('does not guess a travel time from "%s"', (text) => expect(parseMinutes(text)).toBeNull())
  it('shares a bill so the parts always cover it', () => {
    expect(share(10000, 3)).toEqual({ people: 3, tip: 0, withTip: 10000, each: 3334, over: 2 })
    expect(share(8000, 4, 15)).toEqual({ people: 4, tip: 1200, withTip: 9200, each: 2300, over: 0 })
    // Yen has no smaller unit: a part is never ¥1,333.33.
    expect(share(400000, 3, 0, 'JPY')).toMatchObject({ each: 133400, over: 200 })
    expect(share(5000, 0)).toMatchObject({ people: 1, each: 5000 })
  })
  it.each([
    ['Dinner came to $84.60 for 4 of us', { people: 4 }],
    ['split the bill between three, 15% tip', { people: 3, tipPercent: 15 }],
    ['Pizza 42 shared by 6 people plus a tip of 10 percent', { people: 6, tipPercent: 10 }],
    ['Milk 1.89, bread 2.50, I have a 10', {}],
    ['which is cheaper between 2 and 3 litres', {}],
    ['lunch 20 with 18% service charge', { tipPercent: 18 }],
    ['4 of us ordered 2 pizzas', { people: 4 }],
    ['dinner 60 split 3 ways', { people: 3 }],
    ['Dinner $80, split 50/50', { people: 2 }],
    // A number is only a head count when the words say so. Each of these once divided the bill.
    ['Dinner $80, split 2 pizzas', {}],
    ['we shared 3 plates, 45 total', {}],
    ['bus fare 3.50 between 2 stops', {}],
    ['table 6, bill 90', {}],
    ['family meal feeds 4 people 30', {}],
    // A discount is not a tip, and a car service is not a service charge.
    ['oil service 20% off', {}],
    ['20% off for 4 items', {}],
    ['tip 5 dollars', {}],
    ['service charge 12.50', {}],
    ['service charge of 12.5%', { tipPercent: 12.5 }],
    ['100% tip on $20', { tipPercent: 100 }],
    ['Dinner $80, split by 2 + 15% tip', { people: 2, tipPercent: 15 }],
    ['Dinner 90 split between the 3 friends', { people: 3 }],
    // From the second review: each of these was once read as a head count or a tip.
    ['115% tip on $20', {}],
    ['Split 2.5 kg of apples $10', {}],
    ['Between 2.50 and 3.00', {}],
    ['Dinner $60, split by 2.5', {}],
    ['50-50 bread $2.50', {}],
    ['50/50 ground beef $9.99', {}],
    ['Family share pack for 4 people $12', {}],
    ['Share bag (serves 4 people) $5.50', {}],
    ['Shared platter for 3 people $24', {}],
    ['Banana split 2, ice cream $6', {}],
    ['15% service included $80', {}],
    ['20% service tax on $50', {}],
    ['10% service $50', {}],
    ['lunch 20 with 18% service', {}],
  ])('picks out how "%s" is shared', (text, want) => expect(sharingFromText(text)).toEqual(want))
  it.each(['Tri-tip steak', 'Car service', 'Room service', 'Tip-Ex', 'Q-tips'])('keeps "%s" on the bill when a tip is given as a percent', (label) => {
    const read = applyReading(emptyDraft(), { kind: 'total', items: [{ label, amount: '28' }, { label: 'Salad', amount: '12' }], unsure: [] })
    expect(applySharing(read, `${label} 28, salad 12, 15% tip`).total.items.map((i) => i.label)).toEqual([label, 'Salad'])
  })
  it.each(['Tip', '15% tip', 'Tip (15%)', 'Gratuity', 'Service charge'])('drops a line that is only the tip ("%s")', (label) => {
    const read = applyReading(emptyDraft(), { kind: 'total', items: [{ label: 'Dinner', amount: '80' }, { label, amount: '15' }], unsure: [] })
    expect(applySharing(read, 'Dinner 80 plus 15% tip').total.items.map((i) => i.label)).toEqual(['Dinner'])
  })
  it('rounds tax to a whole yen, so a shared bill adds up to what it says', () => {
    const d = emptyDraft('JPY')
    d.total = { items: [{ label: 'Ramen', amount: '105' }], have: '', taxPercent: '10', printedTotal: '', people: '2', tipPercent: '' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.answer).toMatchObject({ kind: 'total', r: { tax: 1100, total: 11600 }, split: { each: 5800, over: 0 } })
    expect(told.notes.map((n) => n.text).join(' ')).not.toContain('more than the bill')
  })
  it('starts a sentence with a capital even when it starts with a time, and does not push midnight a day on', () => {
    const d = emptyDraft()
    d.time = { label: '', now: '12:05 am', target: 'midnight', travel: '' }
    expect(tell('time', d, anchors, TODAY).told!.detail).toMatch(/^Midnight has already passed\./)
    d.time = { label: '', now: '11:50 pm', target: 'midnight', travel: '5' }
    expect(tell('time', d, anchors, TODAY).told!.detail).toBe('That is in 5 minutes. It is at midnight tonight, and getting there takes you 5 minutes.')
    expect(parseClock('12noon')).toBe(720)
  })
  it('does not show a placeholder the model wrote in place of a name, or a currency code that does not exist', () => {
    const reading = (o: object) => toReading(JSON.stringify(o), TODAY)
    const r = reading({ kind: 'total', currency: 'ZZQ', items: [{ label: '[No items listed]', amount: '12.00' }] })
    expect(r).toMatchObject({ kind: 'total', items: [{ label: 'Item', amount: '12' }] })
    expect(r?.currency).toBeUndefined()
    expect(reading({ kind: 'total', currency: 'BYN', items: [{ label: 'Bread', amount: '2' }] })?.currency).toBe('BYN')
  })
  it('works the tip out by code when a sentence gives it as a percent, dropping the line a model made of it', () => {
    // Read in the cloud from "Dinner 84.60 dollars for 4 of us plus 15% tip": the model listed "Tip 15.00".
    const read = applyReading(emptyDraft(), { kind: 'total', items: [{ label: 'Dinner', amount: '84.60' }, { label: 'Tip', amount: '15' }], printedTotal: '99.60', unsure: [] })
    const d = applySharing(read, 'Dinner 84.60 dollars for 4 of us plus 15% tip')
    expect(d.total).toMatchObject({ items: [{ label: 'Dinner', amount: '84.60' }], people: '4', tipPercent: '15', printedTotal: '' })
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.headline).toBe('$24.33 each')
    expect(told.detail).toBe('$97.29 shared between 4 people.')
    // A sentence that says nothing about sharing leaves the read exactly as it was.
    expect(applySharing(read, 'Dinner 84.60 and a tip of 15 dollars')).toBe(read)
  })
  it.each([
    ['Electricity bill 84.20 dollars due 3 December', { y: 2026, m: 12, d: 3 }],
    ['Gas bill $61.30 due by Dec 5th, 2026', { y: 2026, m: 12, d: 5 }],
    ['pay 40 on the 3rd of January', { y: 2027, m: 1, d: 3 }],
    ['rent 900 due 2026-12-01', { y: 2026, m: 12, d: 1 }],
    ['water bill 30.50 due 25/12/2026', { y: 2026, m: 12, d: 25 }],
  ])('takes the date from "%s"', (text, want) => expect(dateFromText(text, TODAY)).toEqual(want))
  it.each(['Gas bill 61.30', 'bill dated 1 Nov, due 28 Nov', 'due in 3 days', 'march to the shop for 3 apples', 'water bill 30.50 due 03/04/2026'])(
    'does not guess a date from "%s"', (text) => expect(dateFromText(text, TODAY)).toBeNull())
  it('uses the date in the sentence when a model reshaped it (read on a Pixel: "3 December" came back as 2024-03-03)', () => {
    const r = toReading(JSON.stringify({ kind: 'bill', currency: 'USD', label: 'Electricity bill', amountDue: '84.20', dueDate: '2024-03-03' }), TODAY)!
    expect(r.unsure).toContain('bill.due')
    const fixed = applyTypedDate(applyReading(emptyDraft(), r), 'Electricity bill 84.20 dollars due 3 December', TODAY)
    expect(fixed.set).toBe(true)
    expect(tell('bill', fixed.draft, anchors, TODAY).told!.headline).toBe('Pay $84.20 in 17 days')
  })
  it('answers a shared restaurant bill with each person’s part, and judges "enough" against that part', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Dinner', amount: '80' }], have: '', taxPercent: '', printedTotal: '', people: '4', tipPercent: '15' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.headline).toBe('$23 each')
    expect(told.detail).toBe('$92 shared between 4 people.')
    expect(told.notes[0].text).toBe('That includes a tip of $12, which is 15% of the bill.')
    d.total.have = '20'
    const short = tell('total', d, anchors, TODAY).told!
    expect(short.headline).toBe('You are $3 short')
    expect(short.detail).toBe('Your part is $23. You have $20.')
    d.total.have = '25'
    expect(tell('total', d, anchors, TODAY).told!.detail).toBe('Your part is $23. You get $2 back from $25.')
  })
  it('adds a tip for one person without calling it a share', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Lunch', amount: '20' }], have: '', taxPercent: '', printedTotal: '', people: '', tipPercent: '20' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.headline).toBe('It comes to $24')
    expect(told.answer).toMatchObject({ kind: 'total', split: { people: 1, tip: 400, each: 2400 } })
  })
  it('rejects a number of people it cannot use, and answers for the whole bill', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Dinner', amount: '80' }], have: '', taxPercent: '', printedTotal: '', people: '2.5', tipPercent: '' }
    const out = tell('total', d, anchors, TODAY)
    expect(out.problems['total.people']).toBeTruthy()
    expect(out.told!.headline).toBe('It comes to $80')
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
    d.total = { items: [{ label: 'Milk', amount: '10.00' }], have: '', taxPercent: '10', printedTotal: '', people: '', tipPercent: '' }
    expect(tell('total', d, anchors, TODAY).told!.headline).toBe('It comes to $11')
  })
  it('takes exactly the price of a set-aside item off a receipt whose lines disagree with its total', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Coffee', amount: '5.00', off: true }, { label: 'Cake', amount: '15.00' }], have: '', taxPercent: '', printedTotal: '100.00', people: '', tipPercent: '' }
    expect(tell('total', d, anchors, TODAY).told!.headline).toBe('It comes to $95')
  })
  it('keeps the basket on screen when everything is set aside, so things can be tapped back', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'Milk', amount: '1.89', off: true }, { label: 'Bread', amount: '2.50', off: true }], have: '10', taxPercent: '', printedTotal: '', people: '', tipPercent: '' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.headline).toBe('Nothing left in the basket')
    expect(told.answer.kind === 'total' && told.answer.lines.length).toBe(2)
  })
  it('never makes the total go UP when an item is set aside on a receipt whose lines disagree', () => {
    const d = emptyDraft()
    d.total = { items: [{ label: 'A', amount: '10.00', off: true }, { label: 'B', amount: '10.00' }], have: '', taxPercent: '', printedTotal: '8.00', people: '', tipPercent: '' }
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
    d.total = { items: [{ label: 'Milk', amount: '3.49' }, { label: 'Eggs', amount: '5.10' }], have: '', taxPercent: '', printedTotal: '26.69', people: '', tipPercent: '' }
    const told = tell('total', d, anchors, TODAY).told!
    expect(told.notes[0]).toMatchObject({ tone: 'warn' })
    // The receipt's own total is what was charged, so that is the answer.
    expect(told.headline).toBe('It comes to $26.69')
  })
})
