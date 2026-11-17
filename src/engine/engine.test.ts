import { describe, expect, it } from 'vitest'
import {
  bestAnchor, compare, discount, formatDuration, friendlyCount, parseClock,
  parseMoney, shareWords, timeUntil, total, type Anchor,
} from './engine'

describe('parseMoney', () => {
  it.each([
    ['£12.50', 1250], ['12,50 €', 1250], ['$1,299', 129900], ['1.299,00', 129900],
    ['40', 4000], ['0.5', 50], ['$3', 300], ['1,234.5', 123450],
  ])('%s -> %d', (input, cents) => expect(parseMoney(input)).toBe(cents))
  it('rejects text with no digits', () => expect(parseMoney('free')).toBeNull())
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
  it('finds the cheaper pack across units', () => {
    const r = compare(
      { label: 'Small', price: 250, quantity: 500, unit: 'g' },
      { label: 'Big', price: 420, quantity: 1, unit: 'kg' },
    )
    expect(r.comparable).toBe(true)
    expect(r.cheaper).toBe('b')
    expect(r.perShared[0]).toBeCloseTo(50)
    expect(r.perShared[1]).toBeCloseTo(42)
    expect(r.sharedLabel).toBe('100 g')
  })
  it('refuses to compare grams with litres', () => {
    const r = compare(
      { label: 'A', price: 100, quantity: 1, unit: 'kg' },
      { label: 'B', price: 100, quantity: 1, unit: 'l' },
    )
    expect(r.comparable).toBe(false)
  })
  it('calls near-identical prices the same', () => {
    const r = compare(
      { label: 'A', price: 1000, quantity: 10, unit: 'items' },
      { label: 'B', price: 1005, quantity: 10, unit: 'items' },
    )
    expect(r.cheaper).toBe('same')
  })
})

describe('total', () => {
  const items = [{ label: 'Milk', amount: 189 }, { label: 'Bread', amount: 250 }, { label: 'Eggs', amount: 399 }]
  it('adds up', () => expect(total(items).total).toBe(838))
  it('says how much change', () => expect(total(items, 1000)).toMatchObject({ enough: true, difference: 162 }))
  it('says how much short', () => expect(total(items, 500)).toMatchObject({ enough: false, difference: 338 }))
})

describe('time', () => {
  it.each([['14:05', 845], ['2:05 pm', 845], ['9am', 540], ['12am', 0], ['12:30 pm', 750], ['23.59', 1439]])(
    '%s -> %d', (s, m) => expect(parseClock(s)).toBe(m))
  it.each(['25:00', '13pm', '9:75', 'noonish'])('rejects %s', (s) => expect(parseClock(s)).toBeNull())
  it('counts minutes until', () => {
    expect(timeUntil(845, 930)).toMatchObject({ minutes: 85, hours: 1, restMinutes: 25, tomorrow: false })
  })
  it('wraps past midnight', () => {
    expect(timeUntil(1380, 30)).toMatchObject({ minutes: 90, tomorrow: true })
  })
  it('formats durations in words', () => {
    expect(formatDuration(85)).toBe('1 hour 25 minutes')
    expect(formatDuration(60)).toBe('1 hour')
    expect(formatDuration(1)).toBe('1 minute')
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
  it('returns null with nothing to compare against', () => {
    expect(bestAnchor(1000, [])).toBeNull()
  })
  it('names shares in words', () => {
    expect(shareWords(0.25)).toBe('a quarter')
    expect(shareWords(0.3)).toBe('about a third')
    expect(shareWords(0.5)).toBe('half')
  })
})
