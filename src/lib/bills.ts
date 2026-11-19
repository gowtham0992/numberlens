import { daysBetween, parseDate, parseMoney, type Ymd } from '../engine/engine'

/**
 * Bills the person has saved, kept only on this device (browser storage, or the
 * Android app's own storage). Nothing here is ever sent anywhere: a list of what
 * someone owes, and when, is exactly the kind of thing that should stay private.
 */
export interface SavedBill {
  id: string
  label: string
  /** as typed or read, e.g. "84.20" */
  amount: string
  currency: string
  /** YYYY-MM-DD */
  due: string
  usual: string
}

const KEY = 'numberlens.bills.v1'

export function loadBills(): SavedBill[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? (raw as SavedBill[]).filter((b) => b && typeof b.id === 'string') : []
  } catch {
    return []
  }
}

function store(bills: SavedBill[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(bills)) } catch { /* private mode: the list lasts for this visit only */ }
}

/** The same bill is not saved twice: same name, amount and due date. */
export function sameBill(a: Omit<SavedBill, 'id'>, b: Omit<SavedBill, 'id'>): boolean {
  return a.label.trim().toLowerCase() === b.label.trim().toLowerCase() && parseMoney(a.amount) === parseMoney(b.amount) && a.due === b.due
}

export function addBill(bills: SavedBill[], bill: Omit<SavedBill, 'id'>): SavedBill[] {
  if (bills.some((b) => sameBill(b, bill))) return bills
  const next = [...bills, { ...bill, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }]
  store(next)
  return next
}

export function removeBill(bills: SavedBill[], id: string): SavedBill[] {
  const next = bills.filter((b) => b.id !== id)
  store(next)
  return next
}

/** Days from today until the bill is due (negative when late), or null if the date cannot be read. */
export function daysLeft(bill: SavedBill, today: Ymd): number | null {
  const due = parseDate(bill.due, today)
  return due ? daysBetween(today, due) : null
}

/** Soonest first; late bills at the top. */
export function sortBills(bills: SavedBill[], today: Ymd): SavedBill[] {
  return [...bills].sort((a, b) => (daysLeft(a, today) ?? 9999) - (daysLeft(b, today) ?? 9999))
}

export function whenWords(days: number | null): string {
  if (days === null) return 'date not clear'
  if (days === 0) return 'due today'
  if (days === 1) return 'due tomorrow'
  if (days > 1) return `in ${days} days`
  if (days === -1) return '1 day late'
  return `${-days} days late`
}
