import { beforeEach, describe, expect, it } from 'vitest'
import { addBill, daysLeft, loadBills, removeBill, sortBills, whenWords, type SavedBill } from './bills'

const TODAY = { y: 2026, m: 11, d: 18 }
const bill = (label: string, due: string): Omit<SavedBill, 'id'> => ({ label, amount: '50', currency: 'USD', due, usual: '' })

describe('saved bills', () => {
  beforeEach(() => {
    const data = new Map<string, string>()
    globalThis.localStorage = {
      getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k), clear: () => data.clear(), key: () => null, length: 0,
    } as Storage
  })

  it('saves, keeps across loads, and does not save the same bill twice', () => {
    let list = addBill([], bill('Gas', '2026-12-05'))
    list = addBill(list, bill('gas ', '2026-12-05'))
    expect(list).toHaveLength(1)
    expect(loadBills()).toHaveLength(1)
  })
  it('removes a paid bill', () => {
    const list = addBill([], bill('Gas', '2026-12-05'))
    expect(removeBill(list, list[0].id)).toEqual([])
    expect(loadBills()).toEqual([])
  })
  it('puts late bills first, then the soonest', () => {
    let list = addBill([], bill('Later', '2026-12-20'))
    list = addBill(list, bill('Late', '2026-11-10'))
    list = addBill(list, bill('Soon', '2026-11-20'))
    expect(sortBills(list, TODAY).map((b) => b.label)).toEqual(['Late', 'Soon', 'Later'])
  })
  it('says when, in words', () => {
    expect(whenWords(daysLeft({ ...bill('x', '2026-11-18'), id: '1' }, TODAY))).toBe('due today')
    expect(whenWords(2)).toBe('in 2 days')
    expect(whenWords(-3)).toBe('3 days late')
  })
  it('survives storage that is broken or blocked', () => {
    globalThis.localStorage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } } as unknown as Storage
    expect(loadBills()).toEqual([])
    expect(addBill([], bill('Gas', '2026-12-05'))).toHaveLength(1)
  })
})
