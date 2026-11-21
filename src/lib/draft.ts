import {
  bestAnchor, cashPlan, compare, dateFromText, daysBetween, discount, discountTo, formatClock, formatDate, formatDuration, formatMoney,
  parseClock, parseCount, parseDate, parseMinutes, parseMoney, resolveClock, share, shareWords, sharingFromText, timeUntil, total, trimNumber,
  type Anchor, type AnchorMatch, type CashPlan, type CompareResult, type DiscountResult, type ShareResult, type TimeResult,
  type TotalResult, type Ymd,
} from '../engine/engine'
import { TAX_LINE, type Kind, type OfferFields, type Reading } from '../engine/interpret'

export type { Kind }

/** What the person sees and can correct: plain strings, exactly as typed or read. */
export interface Draft {
  currency: string
  /** `now` is the reduced price, when a label prints "was / now" instead of a percent */
  discount: { label: string; price: string; percentOff: string; now: string }
  compare: { a: OfferFields; b: OfferFields }
  /** `off` marks an item set aside ("what if I put this back?"): still listed, not counted */
  /** `people` and `tipPercent` are for sharing a bill: how many pay, and a tip added first */
  total: { items: { label: string; amount: string; off?: boolean }[]; have: string; taxPercent: string; printedTotal: string; people: string; tipPercent: string }
  /** `travel` is how long it takes to get there, so the answer can be when to leave */
  time: { label: string; now: string; target: string; travel: string }
  bill: { label: string; amount: string; due: string; usual: string; minimum: string }
}

export function clockNow(): string {
  const d = new Date()
  return formatClock(d.getHours() * 60 + d.getMinutes())
}

export function emptyDraft(currency = 'USD'): Draft {
  return {
    currency,
    discount: { label: '', price: '', percentOff: '', now: '' },
    compare: {
      a: { label: 'First one', price: '', quantity: '', unit: '' },
      b: { label: 'Second one', price: '', quantity: '', unit: '' },
    },
    total: { items: [{ label: '', amount: '' }], have: '', taxPercent: '', printedTotal: '', people: '', tipPercent: '' },
    time: { label: '', now: clockNow(), target: '', travel: '' },
    bill: { label: '', amount: '', due: '', usual: '', minimum: '' },
  }
}

function isoIn(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const EXAMPLES: { kind: Kind; title: string; hint: string; fill: (d: Draft) => Draft }[] = [
  {
    kind: 'discount', title: 'A sale tag', hint: 'Jacket, 30% off',
    fill: (d) => ({ ...d, discount: { label: 'Rain jacket', price: '40', percentOff: '30', now: '' } }),
  },
  {
    kind: 'compare', title: 'A multi-buy deal', hint: '3 for 5, or 1.89 each?',
    fill: (d) => ({
      ...d,
      compare: {
        a: { label: '3 pack', price: '5', quantity: '3', unit: 'item' },
        b: { label: 'Single', price: '1.89', quantity: '1', unit: 'item' },
      },
    }),
  },
  {
    kind: 'total', title: 'A basket at the till', hint: 'Is a 10 note enough?',
    fill: (d) => ({
      ...d,
      total: {
        items: [{ label: 'Milk', amount: '1.89' }, { label: 'Bread', amount: '2.50' }, { label: 'Eggs', amount: '3.99' }],
        have: '10', taxPercent: '', printedTotal: '', people: '', tipPercent: '',
      },
    }),
  },
  {
    kind: 'time', title: 'A departure board', hint: 'When do I leave for the 3:30 bus?',
    fill: (d) => ({ ...d, time: { label: 'The bus', now: '2:05 pm', target: '3:30 pm', travel: '20' } }),
  },
  {
    kind: 'bill', title: 'A bill to pay', hint: 'How much, and by when?',
    fill: (d) => ({ ...d, bill: { label: 'Electricity', amount: '84.20', due: isoIn(12), usual: '67', minimum: '' } }),
  },
]

/**
 * Copy what the model read into the editable draft. Every field of that
 * question is replaced: one the model did not read is cleared, never left
 * holding the last answer's value. `addToBasket` appends a new list of
 * prices to the current one instead (scanning a trolley item by item).
 */
export function applyReading(d: Draft, r: Reading, addToBasket = false): Draft {
  const currency = r.currency ?? d.currency
  switch (r.kind) {
    case 'discount':
      return { ...d, currency, discount: { label: r.label, price: r.price, percentOff: r.percentOff, now: r.now } }
    case 'compare':
      return { ...d, currency, compare: { a: r.a, b: r.b } }
    case 'total': {
      // Prices in another currency start a new list: adding euros to dollars would be a wrong total.
      const sameMoney = !r.currency || r.currency === d.currency
      const kept = addToBasket && sameMoney ? d.total.items.filter((i) => i.amount.trim()) : []
      return {
        ...d, currency,
        total: {
          items: [...kept, ...r.items],
          have: r.have ?? (addToBasket ? d.total.have : ''),
          taxPercent: addToBasket ? d.total.taxPercent : '',
          // A printed total belongs to one receipt; it means nothing for a basket built from several reads.
          printedTotal: addToBasket && kept.length ? '' : r.printedTotal ?? '',
          // Sharing is the person's own choice, not something read: it is kept while a basket is built up, and cleared for a new receipt.
          people: addToBasket ? d.total.people : '',
          tipPercent: addToBasket ? d.total.tipPercent : '',
        },
      }
    }
    case 'time':
      // A flagged time is left blank, so no wait is shown until the person has looked at it.
      // (A departure photo with no clock on it must not quietly use this device's clock.)
      return {
        ...d,
        time: {
          label: r.label,
          target: r.unsure.includes('time.target') ? '' : r.target,
          now: r.unsure.includes('time.now') ? '' : r.now ?? clockNow(),
          // How long it takes to get there is the person's own number, so a new photo does not carry an old one over.
          travel: '',
        },
      }
    case 'bill':
      return { ...d, currency, bill: { label: r.label, amount: r.amount, due: r.due, usual: '', minimum: r.minimum } }
  }
}

/**
 * Sharing said in a typed sentence ("for 4 of us, plus a 15% tip"), applied to the bill just read.
 * A model asked to list prices tends to turn "15% tip" into a line of 15.00, so when the sentence
 * gives the tip as a percent, any tip line it listed is dropped and the tip is worked out by code.
 */
export function applySharing(d: Draft, typed: string): Draft {
  const said = sharingFromText(typed)
  if (said.people === undefined && said.tipPercent === undefined) return d
  const tipSaid = said.tipPercent !== undefined
  // Only a line that is nothing but the tip is dropped. "Tri-tip steak", "Car service" and "Room service" are things bought.
  const TIP_LINE = /^\s*(?:\d+(?:\.\d+)?\s*%\s*)?(?:tips?|gratuity|service charge)(?:\s*\(?\d+(?:\.\d+)?\s*%\)?)?\s*$/i
  const items = tipSaid ? d.total.items.filter((i) => !TIP_LINE.test(i.label)) : d.total.items
  return {
    ...d,
    total: {
      ...d.total,
      items: items.length ? items : d.total.items,
      // A total the model stated may already have its own tip line added in, so it no longer applies.
      printedTotal: tipSaid ? '' : d.total.printedTotal,
      people: said.people !== undefined ? String(said.people) : d.total.people,
      tipPercent: tipSaid ? String(said.tipPercent) : d.total.tipPercent,
    },
  }
}

/**
 * For a bill read from a typed sentence: when the sentence states exactly one date, that date is the
 * due date, whatever the model made of it. Returns the draft, and whether the date was set this way.
 */
export function applyTypedDate(d: Draft, typed: string, today: Ymd): { draft: Draft; set: boolean } {
  const date = dateFromText(typed, today)
  if (!date) return { draft: d, set: false }
  const due = `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`
  return { draft: { ...d, bill: { ...d.bill, due } }, set: true }
}

// ---------- the answer ----------

export type Answer =
  | { kind: 'discount'; label: string; r: DiscountResult }
  | { kind: 'compare'; a: string; b: string; r: CompareResult }
  | { kind: 'total'; items: { label: string; amount: number }[]; lines: BasketLine[]; r: TotalResult; cash: CashPlan | null; split?: ShareResult }
  /** `travel` is the minutes it takes to get there (0 when not given); `leave` is the time to set off */
  | { kind: 'time'; now: number; target: number; r: TimeResult; travel: number; leave?: number; label: string }
  | { kind: 'bill'; amount: number; due: Ymd; days: number; usual?: number }

/** One line of the basket as shown in the picture. `index` is its place in the draft, for tapping it in or out. */
export interface BasketLine { label: string; amount: number; off: boolean; index: number }

export interface Told {
  answer: Answer
  /** The one thing to know, in a few words. */
  headline: string
  /** A supporting line. */
  detail: string
  /** Extra plain facts, each its own short line. */
  notes: { text: string; tone: 'ok' | 'warn' }[]
  /** 'warn' when the answer is bad news or needs care. */
  tone: 'ok' | 'warn'
  /** The amount worth comparing against the person's yardsticks, if any. */
  anchorAmount?: number
  anchor?: AnchorMatch | null
}

export interface Outcome {
  told: Told | null
  /** field key -> what is wrong with it, shown under that field */
  problems: Record<string, string>
  /** when there is no answer yet: the one thing still needed */
  need?: string
}

const MONEY_HINT = 'Type an amount like 12.50'

/** For a sentence that starts with a time: "Midnight has already passed." */
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** A typed amount that must be above zero. `undefined` when the box is empty. */
function amount(input: string, key: string, problems: Record<string, string>): number | undefined {
  if (!input.trim()) return undefined
  const cents = parseMoney(input)
  if (cents === null) { problems[key] = MONEY_HINT; return undefined }
  if (cents <= 0) { problems[key] = 'This needs to be more than zero'; return undefined }
  return cents
}

/** Work out the answer for the current tab. */
export function tell(kind: Kind, d: Draft, anchors: Anchor[], today: Ymd): Outcome {
  const m = (c: number) => formatMoney(c, d.currency)
  const problems: Record<string, string> = {}
  const none = (need: string): Outcome => ({ told: null, problems, need })

  if (kind === 'discount') {
    const price = amount(d.discount.price, 'discount.price', problems)
    const now = amount(d.discount.now, 'discount.now', problems)
    const pctText = d.discount.percentOff.trim()
    const pct = Number(pctText.replace('%', ''))
    if (pctText && !(pct > 0 && pct <= 100)) problems['discount.percentOff'] = 'Type a number from 1 to 100'
    if (price === undefined) return none('Add the price on the tag.')
    if (now !== undefined && now >= price) problems['discount.now'] = 'The price now should be lower than the price before'
    const useNow = now !== undefined && now < price
    if (!useNow && (!pctText || problems['discount.percentOff'])) return none('Add the percent off, or the price now.')
    const r = useNow ? discountTo(price, now) : discount(price, pct)
    const anchor = bestAnchor(r.pay, anchors)
    return {
      problems,
      told: {
        answer: { kind, label: d.discount.label || 'This', r },
        headline: `You pay ${m(r.pay)}`,
        detail: `You save ${m(r.save)}. That is ${shareWords(1 - r.payShare)} off the price.`,
        notes: [], tone: 'ok', anchorAmount: r.pay, anchor,
      },
    }
  }

  if (kind === 'compare') {
    const side = (o: OfferFields, key: 'a' | 'b') => {
      const price = amount(o.price, `compare.${key}.price`, problems)
      const q = o.quantity.trim() ? parseCount(o.quantity) : null
      if (o.quantity.trim() && q === null) problems[`compare.${key}.quantity`] = 'Type how much you get, like 500'
      return { label: o.label.trim() || (key === 'a' ? 'First one' : 'Second one'), price, quantity: q ?? undefined, unit: o.unit }
    }
    const a = side(d.compare.a, 'a'), b = side(d.compare.b, 'b')
    if (a.price === undefined || b.price === undefined) return none('Add both prices.')
    if (a.quantity === undefined || b.quantity === undefined) return none('Add how much you get for each price.')
    // No unit is never guessed: grams and items would give different answers.
    if (!a.unit || !b.unit) return none('Choose the unit for each one (g, ml, item…).')
    const r = compare(
      { label: a.label, price: a.price, quantity: a.quantity, unit: a.unit },
      { label: b.label, price: b.price, quantity: b.quantity, unit: b.unit },
    )
    const answer: Answer = { kind, a: a.label, b: b.label, r }
    if (!r.comparable) {
      return {
        problems,
        told: {
          answer, tone: 'warn', notes: [],
          headline: 'These can’t be compared',
          detail: 'One is sold by weight and the other by volume or by count. Pick the same kind of unit for both.',
        },
      }
    }
    const line = `To get ${r.sameLabel}: ${a.label} costs ${m(r.costForSame[0])}, ${b.label} costs ${m(r.costForSame[1])}.`
    if (r.cheaper === 'same') {
      return { problems, told: { answer, tone: 'ok', notes: [], headline: 'They cost the same', detail: `${line} Pick whichever size suits you.` } }
    }
    const win = r.cheaper === 'a' ? a : b
    return {
      problems,
      told: {
        answer, tone: 'ok', notes: [],
        headline: `${win.label} is cheaper`,
        detail: `${line} You save ${m(r.saving)}.`,
      },
    }
  }

  if (kind === 'total') {
    const lines: BasketLine[] = []
    d.total.items.forEach((it, i) => {
      if (!it.amount.trim()) return
      // A minus amount is a discount line, as printed on receipts.
      const cents = parseMoney(it.amount)
      if (cents === null) { problems[`total.items.${i}`] = MONEY_HINT; return }
      if (cents !== 0) lines.push({ label: it.label.trim() || 'Item', amount: cents, off: Boolean(it.off), index: i })
    })
    // Items set aside stay on the list but are not counted.
    const items = lines.filter((l) => !l.off).map(({ label, amount }) => ({ label, amount }))
    const aside = lines.filter((l) => l.off)
    const have = amount(d.total.have, 'total.have', problems)
    const taxText = d.total.taxPercent.trim()
    const tax = Number(taxText.replace('%', ''))
    if (taxText && !(tax >= 0 && tax <= 50)) problems['total.taxPercent'] = 'Type a number from 0 to 50'
    if (items.length === 0 && aside.length === 0) return none('Add at least one price.')
    if (items.length === 0) {
      // Everything has been set aside. Keep the basket on screen so things can be tapped back in.
      return {
        problems,
        told: {
          answer: { kind, items, lines, r: total([], undefined), cash: null },
          headline: 'Nothing left in the basket', detail: 'Everything is set aside. Tap an item to put it back.',
          notes: [], tone: 'ok',
        },
      }
    }
    if (items.reduce((x, i) => x + i.amount, 0) <= 0) return none('The discounts here are as big as the prices. Check the list for a wrong minus sign.')
    const taxRate = taxText && !problems['total.taxPercent'] ? tax : 0
    const summed = total(items, have, taxRate, d.currency)
    // When a receipt prints its own total and the lines read from it do not add up to it, the printed
    // total is the amount that was actually charged. Answer with that, and say the lines need a look.
    // (Typing a tax rate or editing the list clears the printed total, so this only applies to a receipt as read.)
    const printedTotal = d.total.printedTotal.trim() ? parseMoney(d.total.printedTotal) : null
    const allLines = lines.reduce((x, l) => x + l.amount, 0)
    const disagrees = printedTotal !== null && printedTotal > 0 && taxRate === 0 && Math.abs(printedTotal - allLines) > 1
    // Things set aside come off the printed total too, so tapping one out changes the answer by its own price and no more.
    const asideSum = aside.reduce((x, l) => x + l.amount, 0)
    // If what is set aside is worth more than the whole printed total, the lines are too unreliable to subtract:
    // scale the printed total by the share of the list that is still in.
    const trusted = !disagrees ? 0
      : asideSum < printedTotal ? printedTotal - asideSum
        : Math.round(printedTotal * (allLines > 0 ? Math.max(allLines - asideSum, 0) / allLines : 0))
    const r = disagrees && trusted > 0 ? { ...total([{ label: 'Receipt total', amount: trusted }], have), subtotal: trusted } : summed
    // Sharing the bill, with or without a tip added first.
    const peopleText = d.total.people.trim()
    const peopleN = Number(peopleText)
    if (peopleText && !(Number.isInteger(peopleN) && peopleN >= 1 && peopleN <= 50)) problems['total.people'] = 'Type how many people, like 4'
    const tipText = d.total.tipPercent.trim()
    const tipN = Number(tipText.replace('%', ''))
    if (tipText && !(tipN >= 0 && tipN <= 100)) problems['total.tipPercent'] = 'Type a number from 0 to 100'
    const people = peopleText && !problems['total.people'] ? peopleN : 1
    const tipRate = tipText && !problems['total.tipPercent'] ? tipN : 0
    const split = people > 1 || tipRate > 0 ? share(r.total, people, tipRate, d.currency) : undefined
    const sharing = split !== undefined && split.people > 1
    const bill = split ? split.withTip : r.total
    // When the bill is shared, "do I have enough" is about your own part of it.
    const mine = split ? split.each : r.total
    const enough = r.have === undefined ? undefined : r.have >= mine
    const gap = r.have === undefined ? undefined : Math.abs(r.have - mine)
    const anchor = bestAnchor(mine, anchors)
    const notes: Told['notes'] = []
    if (split && split.tip > 0) notes.push({ text: `That includes a tip of ${m(split.tip)}, which is ${trimNumber(tipRate)}% of the bill.`, tone: 'ok' })
    if (sharing && split.over > 0) notes.push({ text: `Each part is rounded up, so together you pay ${m(split.over)} more than the bill.`, tone: 'ok' })
    if (aside.length) notes.push({ text: `${aside.length === 1 ? `${aside[0].label} is` : `${aside.length} things are`} set aside and not counted.`, tone: 'ok' })
    if (r.tax > 0) notes.push({ text: `That includes ${m(r.tax)} of tax.`, tone: 'ok' })
    if (r.tax > 0 && items.some((i) => TAX_LINE.test(i.label))) {
      notes.push({ text: 'This list already has a tax line, so the tax may be counted twice. Clear "Tax added at the till" if so.', tone: 'warn' })
    }
    const printed = d.total.printedTotal.trim() ? parseMoney(d.total.printedTotal) : null
    if (printed !== null && printed > 0 && (aside.length === 0 || disagrees)) {
      notes.push(!disagrees
        ? { text: `This matches the total printed on the receipt.`, tone: 'ok' }
        : { text: `That is ${aside.length ? 'worked out from' : ''} the total printed on the receipt${aside.length ? ', less what you set aside' : ''}. The lines read from it add up to ${m(allLines)}, so one is misread or missing. Check the list.`.replace('That is  the', 'That is the'), tone: 'warn' })
    }
    // What to hand over: for the whole total when there is enough (or no amount given).
    const cash = r.have === undefined || enough ? cashPlan(mine, d.currency) : null
    const answer: Answer = { kind, items, lines, r: r.have === undefined ? r : { ...r, enough, difference: gap }, cash, split }
    const count = disagrees ? 'Taken from the receipt’s own total.' : `${items.length} ${items.length === 1 ? 'thing' : 'things'} added up.`
    if (r.have === undefined) {
      return {
        problems,
        told: {
          answer, tone: 'ok', notes, anchorAmount: mine, anchor,
          headline: sharing ? `${m(mine)} each` : `It comes to ${m(bill)}`,
          detail: sharing ? `${m(bill)} shared between ${split.people} people.` : count,
        },
      }
    }
    const lead = sharing ? `Your part is ${m(mine)}` : `It comes to ${m(bill)}`
    return {
      problems,
      told: {
        answer, notes, tone: enough ? 'ok' : 'warn',
        headline: enough ? (gap === 0 ? 'You have exactly enough' : 'You have enough') : `You are ${m(gap!)} short`,
        detail: enough
          ? gap === 0 ? `${lead}, and you have ${m(r.have)}.` : `${lead}. You get ${m(gap!)} back from ${m(r.have)}.`
          : `${lead}. You have ${m(r.have)}.`,
        anchorAmount: mine, anchor,
      },
    }
  }

  if (kind === 'time') {
    const now = d.time.now.trim() ? parseClock(d.time.now) : null
    if (d.time.now.trim() && now === null) problems['time.now'] = 'Type a time like 2:05 pm'
    if (now === null) return none('Add the time now.')
    const target = d.time.target.trim() ? resolveClock(d.time.target, now) : null
    if (d.time.target.trim() && target === null) problems['time.target'] = 'Type a time like 3:30 pm'
    if (target === null) return none('Add the time it happens.')
    const r = timeUntil(now, target)
    const what = d.time.label.trim()
    // How long it takes to get there turns "how long until" into "when do I leave".
    const travelText = d.time.travel.trim()
    const travelN = travelText ? parseMinutes(travelText) : 0
    if (travelText && (travelN === null || travelN > 600)) problems['time.travel'] = 'Type the minutes, like 20'
    const travel = travelText && !problems['time.travel'] ? travelN! : 0
    const free = r.minutes - travel
    const leave = travel > 0 && free >= 0 ? (now + free) % 1440 : undefined
    const answer: Answer = { kind, now, target, r, travel, leave, label: what }
    // Midnight is the end of today, so "midnight tomorrow" would point a whole day too far.
    const nextDay = !r.tomorrow ? '' : target === 0 ? ' tonight' : ' tomorrow'
    const notes: Told['notes'] = []
    if (!/[ap]\.?m/i.test(d.time.target) && parseClock(d.time.target)! !== target) {
      notes.push({ text: `"${d.time.target.trim()}" was read as ${formatClock(target)}. Add am or pm if that is wrong.`, tone: 'ok' })
    }
    if (r.missedBy !== undefined) {
      return {
        problems,
        told: {
          answer, notes, tone: 'warn',
          headline: `That was ${formatDuration(r.missedBy)} ago`,
          detail: `${capital(formatClock(target))} has already passed. It is ${formatClock(now)} now. The next ${formatClock(target)} is in ${formatDuration(r.minutes)}.`,
        },
      }
    }
    if (travel > 0) {
      const goes = `${capital(what) || 'It'} is at ${formatClock(target)}${nextDay}, and getting there takes you ${formatDuration(travel)}.`
      if (free < 0) {
        return {
          problems,
          told: { answer, notes, tone: 'warn', headline: `You would be ${formatDuration(-free)} late`, detail: `${goes} That is only ${formatDuration(r.minutes)} from now.` },
        }
      }
      return {
        problems,
        told: {
          answer, notes, tone: free === 0 ? 'warn' : 'ok',
          headline: free === 0 ? 'Leave now' : `Leave by ${formatClock(leave!)}`,
          detail: `${free === 0 ? '' : `That is in ${formatDuration(free)}. `}${goes}`,
        },
      }
    }
    return {
      problems,
      told: {
        answer, notes, tone: 'ok',
        headline: r.minutes === 0 ? 'It is now' : formatDuration(r.minutes),
        detail: `${what ? `${capital(what)}: ` : ''}from ${formatClock(now)} now until ${formatClock(target)}${nextDay}.`,
      },
    }
  }

  // bill
  const due = d.bill.due.trim() ? parseDate(d.bill.due, today) : null
  if (d.bill.due.trim() && !due) problems['bill.due'] = 'Pick the date it is due'
  const amt = amount(d.bill.amount, 'bill.amount', problems)
  const usual = amount(d.bill.usual, 'bill.usual', problems)
  const minimum = amount(d.bill.minimum, 'bill.minimum', problems)
  if (amt === undefined) return none('Add the amount to pay.')
  if (!due) return none('Add the date it is due.')
  const days = daysBetween(today, due)
  const anchor = bestAnchor(amt, anchors)
  const notes: Told['notes'] = []
  if (usual !== undefined) {
    const diff = (amt - usual) / usual
    notes.push(Math.abs(diff) < 0.05
      ? { text: `That is about the same as your usual ${m(usual)}.`, tone: 'ok' }
      : diff > 0
        ? { text: `That is ${m(amt - usual)} more than your usual ${m(usual)}${diff >= 1.4 ? `, about ${Math.round((amt / usual) * 2) / 2} times as much` : diff >= 0.85 ? ', about double' : `, ${shareWords(diff)} more`}.`, tone: 'warn' }
        : { text: `That is ${m(usual - amt)} less than your usual ${m(usual)}.`, tone: 'ok' })
  }
  if (minimum !== undefined && amt !== undefined && minimum < amt) {
    notes.push({ text: `The least you can pay is ${m(minimum)}. Paying only that leaves ${m(amt - minimum)} still owed.`, tone: 'ok' })
  }
  const when = days > 1 ? `in ${days} days` : days === 1 ? 'tomorrow' : days === 0 ? 'today' : ''
  const weeks = days >= 14 ? ` That is about ${Math.round(days / 7)} weeks away.` : ''
  return {
    problems,
    told: {
      answer: { kind: 'bill', amount: amt, due, days, ...(usual !== undefined ? { usual } : {}) },
      notes, tone: days < 0 ? 'warn' : 'ok', anchorAmount: amt, anchor,
      headline: days >= 0 ? `Pay ${m(amt)} ${when}` : `${m(amt)} was due ${days === -1 ? 'yesterday' : `${-days} days ago`}`,
      detail: `${d.bill.label.trim() ? `${d.bill.label.trim()}. ` : ''}Due ${formatDate(due)}.${weeks}`,
    },
  }
}

// ---------- yardsticks (anchors), kept per currency ----------

const KEY = 'numberlens.anchors.v2'

const tpl = (drink: string, drinks: string, a: number, b: number, c: number): Anchor[] => [
  { id: 'drink', label: drink, plural: drinks, amount: a },
  { id: 'hour', label: 'an hour of your work', plural: 'hours of your work', amount: b },
  { id: 'shop', label: 'a week of groceries', plural: 'weeks of groceries', amount: c },
]

/** Starting examples only. The whole point is that people replace them with their own. */
const DEFAULTS: Record<string, Anchor[]> = {
  USD: tpl('a coffee', 'coffees', 400, 1500, 8000),
  CAD: tpl('a coffee', 'coffees', 450, 1700, 9000),
  AUD: tpl('a coffee', 'coffees', 500, 2400, 12000),
  GBP: tpl('a coffee', 'coffees', 350, 1200, 6000),
  EUR: tpl('a coffee', 'coffees', 300, 1300, 7000),
  INR: tpl('a cup of chai', 'cups of chai', 2000, 15000, 200000),
  JPY: tpl('a coffee', 'coffees', 40000, 110000, 800000),
}

export function loadAnchors(currency: string): Anchor[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Anchor[]>
    if (Array.isArray(all[currency])) return all[currency]
  } catch { /* private mode or bad data: fall through to defaults */ }
  // An unfamiliar currency gets empty yardsticks rather than dollar amounts with a different sign.
  return DEFAULTS[currency] ?? tpl('a coffee', 'coffees', 0, 0, 0)
}

export function saveAnchors(currency: string, anchors: Anchor[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Anchor[]>
    all[currency] = anchors
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* ignore */ }
}
