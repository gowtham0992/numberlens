import { useId, type ReactElement, cloneElement } from 'react'
import type { OfferFields } from '../engine/interpret'
import { clockNow, type Draft, type Kind } from '../lib/draft'

const CURRENCIES = ['USD', 'GBP', 'EUR', 'INR', 'CAD', 'AUD', 'JPY']
const UNITS = ['g', 'kg', 'oz', 'lb', 'ml', 'cl', 'l', 'fl oz', 'item']

interface Props {
  kind: Kind
  draft: Draft
  onChange: (d: Draft) => void
  /** field key -> what is wrong */
  problems: Record<string, string>
  /** field keys the reader could not make out */
  unsure: Set<string>
}

export function Editor({ kind, draft, onChange, problems, unsure }: Props) {
  const f = (key: string) => ({ error: problems[key], unsure: unsure.has(key) })
  const currencies = CURRENCIES.includes(draft.currency) ? CURRENCIES : [draft.currency, ...CURRENCIES]
  const currency = (
    <Field label="Money">
      <select value={draft.currency} onChange={(e) => onChange({ ...draft, currency: e.target.value })}>
        {currencies.map((c) => <option key={c}>{c}</option>)}
      </select>
    </Field>
  )

  if (kind === 'discount') {
    const d = draft.discount
    const set = (patch: Partial<typeof d>) => onChange({ ...draft, discount: { ...d, ...patch } })
    return (
      <div className="form">
        <Field label="What is it?" wide>
          <input value={d.label} onChange={(e) => set({ label: e.target.value })} placeholder="Rain jacket" />
        </Field>
        <Field label="Price on the tag" {...f('discount.price')}>
          <input inputMode="decimal" value={d.price} onChange={(e) => set({ price: e.target.value })} placeholder="40.00" />
        </Field>
        <Field label="Percent off" {...f('discount.percentOff')}>
          <input inputMode="numeric" value={d.percentOff} onChange={(e) => set({ percentOff: e.target.value, now: '' })} placeholder="30" />
        </Field>
        <Field label="or the price now" hint="If the tag shows a new price instead of a percent" {...f('discount.now')}>
          <input inputMode="decimal" value={d.now} onChange={(e) => set({ now: e.target.value, percentOff: '' })} placeholder="28.00" />
        </Field>
        {currency}
      </div>
    )
  }

  if (kind === 'compare') {
    const c = draft.compare
    const offer = (key: 'a' | 'b', o: OfferFields) => {
      const set = (patch: Partial<OfferFields>) => onChange({ ...draft, compare: { ...c, [key]: { ...o, ...patch } } })
      const units = !o.unit || UNITS.includes(o.unit) ? UNITS : [o.unit, ...UNITS]
      const q = f(`compare.${key}.quantity`), u = f(`compare.${key}.unit`)
      return (
        <fieldset className="offer">
          <legend>{key === 'a' ? 'First one' : 'Second one'}</legend>
          <Field label="Name" wide><input value={o.label} onChange={(e) => set({ label: e.target.value })} /></Field>
          <Field label="Price" {...f(`compare.${key}.price`)}>
            <input inputMode="decimal" value={o.price} onChange={(e) => set({ price: e.target.value })} placeholder="2.50" />
          </Field>
          <Field label="How much you get" error={q.error} unsure={q.unsure || u.unsure} group>
            <div className="joined">
              <input inputMode="decimal" value={o.quantity} onChange={(e) => set({ quantity: e.target.value })} placeholder="500" aria-label="Amount" />
              <select value={o.unit} onChange={(e) => set({ unit: e.target.value })} aria-label="Unit">
                {/* No unit is preselected: the app never guesses one. */}
                <option value="">unit?</option>
                {units.map((x) => <option key={x}>{x}</option>)}
              </select>
            </div>
          </Field>
        </fieldset>
      )
    }
    return (
      <div className="form form-stack">
        <div className="offers">{offer('a', c.a)}{offer('b', c.b)}</div>
        <div className="form">{currency}</div>
      </div>
    )
  }

  if (kind === 'total') {
    const t = draft.total
    const setT = (patch: Partial<typeof t>) => onChange({ ...draft, total: { ...t, ...patch } })
    // Changing the list by hand means it is no longer the receipt that was read, so its printed total no longer applies.
    const setItems = (items: typeof t.items) => setT({ items, printedTotal: '' })
    return (
      <div className="form form-stack">
        {unsure.has('total.items') && (
          <p className="field-unsure field-unsure-block">These lines do not add up to the total printed on the receipt. Check each one against the photo.</p>
        )}
        <ul className="lines">
          {t.items.map((it, i) => {
            const err = problems[`total.items.${i}`]
            return (
              <li key={i}>
                <input value={it.label} placeholder="Item" aria-label={`Item ${i + 1} name`}
                  onChange={(e) => setItems(t.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input inputMode="decimal" value={it.amount} placeholder="0.00" aria-label={`Item ${i + 1} price`} aria-invalid={err ? true : undefined}
                  onChange={(e) => setItems(t.items.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                <button type="button" className="icon-btn" aria-label={`Remove item ${i + 1}`} disabled={t.items.length === 1}
                  onClick={() => setItems(t.items.filter((_, j) => j !== i))}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
                {err && <span className="field-error line-error" role="alert">{err}</span>}
              </li>
            )
          })}
        </ul>
        <button type="button" className="link link-add" onClick={() => setItems([...t.items, { label: '', amount: '' }])}>Add another item</button>
        <div className="form">
          <Field label="Money you have" hint="Optional" {...f('total.have')}>
            <input inputMode="decimal" value={t.have} onChange={(e) => setT({ have: e.target.value })} placeholder="10" />
          </Field>
          <Field label="Tax added at the till" hint="Percent. Leave empty if prices already include it." {...f('total.taxPercent')}>
            <input inputMode="decimal" value={t.taxPercent} onChange={(e) => setT({ taxPercent: e.target.value })} placeholder="0" />
          </Field>
          <Field label="Shared between" hint="How many people pay. Leave empty if it is just you." {...f('total.people')}>
            <input inputMode="numeric" value={t.people} onChange={(e) => setT({ people: e.target.value })} placeholder="1" />
          </Field>
          <Field label="Tip to add" hint="Percent of the bill. Leave empty for none." {...f('total.tipPercent')}>
            <input inputMode="decimal" value={t.tipPercent} onChange={(e) => setT({ tipPercent: e.target.value })} placeholder="0" />
          </Field>
          {currency}
        </div>
      </div>
    )
  }

  if (kind === 'time') {
    const t = draft.time
    const set = (patch: Partial<typeof t>) => onChange({ ...draft, time: { ...t, ...patch } })
    return (
      <div className="form">
        <Field label="What is it?" wide>
          <input value={t.label} onChange={(e) => set({ label: e.target.value })} placeholder="The bus" />
        </Field>
        <Field label="Time now" hint="Like 2:05 pm" {...f('time.now')}>
          <input value={t.now} onChange={(e) => set({ now: e.target.value })} placeholder="2:05 pm" />
        </Field>
        <Field label="Time it happens" hint="Like 3:30 pm" {...f('time.target')}>
          <input value={t.target} onChange={(e) => set({ target: e.target.value })} placeholder="3:30 pm" />
        </Field>
        <Field label="Getting there takes" hint="Minutes, like 20. Then you are told when to leave." {...f('time.travel')}>
          <input inputMode="numeric" value={t.travel} onChange={(e) => set({ travel: e.target.value })} placeholder="20" />
        </Field>
        {!t.now.trim() && (
          <button type="button" className="link field-wide" onClick={() => set({ now: clockNow() })}>Use the time on this device now</button>
        )}
      </div>
    )
  }

  const b = draft.bill
  const set = (patch: Partial<typeof b>) => onChange({ ...draft, bill: { ...b, ...patch } })
  return (
    <div className="form">
      <Field label="Who is it from?" wide>
        <input value={b.label} onChange={(e) => set({ label: e.target.value })} placeholder="Electricity" />
      </Field>
      <Field label="Amount to pay" {...f('bill.amount')}>
        <input inputMode="decimal" value={b.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="84.20" />
      </Field>
      <Field label="Date it is due" wide {...f('bill.due')}>
        <input type="date" value={b.due} onChange={(e) => set({ due: e.target.value })} />
      </Field>
      <Field label="What you usually pay" hint="Optional" {...f('bill.usual')}>
        <input inputMode="decimal" value={b.usual} onChange={(e) => set({ usual: e.target.value })} placeholder="67" />
      </Field>
      <Field label="Minimum payment" hint="Optional. On card statements." {...f('bill.minimum')}>
        <input inputMode="decimal" value={b.minimum} onChange={(e) => set({ minimum: e.target.value })} placeholder="25" />
      </Field>
      {currency}
    </div>
  )
}

interface FieldProps {
  label: string
  hint?: string
  error?: string
  unsure?: boolean
  wide?: boolean
  /** the child is a group of controls, not a single one */
  group?: boolean
  children: ReactElement<Record<string, unknown>>
}

function Field({ label, hint, error, unsure, wide, group, children }: FieldProps) {
  const id = useId()
  const notes = [hint && `${id}-h`, error && `${id}-e`, unsure && `${id}-u`].filter(Boolean).join(' ') || undefined
  const control = group ? children : cloneElement(children, { id, 'aria-describedby': notes, 'aria-invalid': error ? true : undefined })
  return (
    <div className={`field${wide ? ' field-wide' : ''}${unsure ? ' is-unsure' : ''}${error ? ' is-error' : ''}`}
      {...(group ? { role: 'group', 'aria-label': label, 'aria-describedby': notes } : {})}>
      {group ? <span className="field-label">{label}</span> : <label className="field-label" htmlFor={id}>{label}</label>}
      {control}
      {hint && !error && !unsure && <span id={`${id}-h`} className="field-hint">{hint}</span>}
      {unsure && !error && <span id={`${id}-u`} className="field-unsure">I could not read this. Please check it.</span>}
      {error && <span id={`${id}-e`} className="field-error" role="alert">{error}</span>}
    </div>
  )
}
