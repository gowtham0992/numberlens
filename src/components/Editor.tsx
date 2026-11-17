import type { ReactNode } from 'react'
import type { Draft, Kind, OfferDraft } from '../lib/draft'

const CURRENCIES = ['USD', 'GBP', 'EUR', 'INR', 'CAD', 'AUD', 'JPY']
const UNITS = ['g', 'kg', 'ml', 'l', 'oz', 'lb', 'item']

export function Editor({ kind, draft, onChange }: { kind: Kind; draft: Draft; onChange: (d: Draft) => void }) {
  const currency = (
    <Field label="Money">
      <select value={draft.currency} onChange={(e) => onChange({ ...draft, currency: e.target.value })}>
        {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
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
        <Field label="Price on the tag">
          <input inputMode="decimal" value={d.price} onChange={(e) => set({ price: e.target.value })} placeholder="40.00" />
        </Field>
        <Field label="Percent off">
          <input inputMode="numeric" value={d.percentOff} onChange={(e) => set({ percentOff: e.target.value })} placeholder="30" />
        </Field>
        {currency}
      </div>
    )
  }

  if (kind === 'compare') {
    const c = draft.compare
    const offer = (key: 'a' | 'b', o: OfferDraft) => {
      const set = (patch: Partial<OfferDraft>) => onChange({ ...draft, compare: { ...c, [key]: { ...o, ...patch } } })
      return (
        <fieldset className="offer">
          <legend>{key === 'a' ? 'First one' : 'Second one'}</legend>
          <Field label="Name" wide><input value={o.label} onChange={(e) => set({ label: e.target.value })} /></Field>
          <Field label="Price"><input inputMode="decimal" value={o.price} onChange={(e) => set({ price: e.target.value })} placeholder="2.50" /></Field>
          <Field label="How much">
            <div className="joined">
              <input inputMode="decimal" value={o.quantity} onChange={(e) => set({ quantity: e.target.value })} placeholder="500" aria-label="Amount" />
              <select value={o.unit} onChange={(e) => set({ unit: e.target.value })} aria-label="Unit">
                {UNITS.map((u) => <option key={u}>{u}</option>)}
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
    const setItems = (items: typeof t.items) => onChange({ ...draft, total: { ...t, items } })
    return (
      <div className="form form-stack">
        <ul className="lines">
          {t.items.map((it, i) => (
            <li key={i}>
              <input value={it.label} placeholder="Item" aria-label={`Item ${i + 1} name`}
                onChange={(e) => setItems(t.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input inputMode="decimal" value={it.amount} placeholder="0.00" aria-label={`Item ${i + 1} price`}
                onChange={(e) => setItems(t.items.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <button className="icon-btn" aria-label={`Remove item ${i + 1}`} disabled={t.items.length === 1}
                onClick={() => setItems(t.items.filter((_, j) => j !== i))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
        <button className="link link-add" onClick={() => setItems([...t.items, { label: '', amount: '' }])}>Add another item</button>
        <div className="form">
          <Field label="Money you have (optional)">
            <input inputMode="decimal" value={t.have} onChange={(e) => onChange({ ...draft, total: { ...t, have: e.target.value } })} placeholder="10" />
          </Field>
          {currency}
        </div>
      </div>
    )
  }

  const t = draft.time
  const set = (patch: Partial<typeof t>) => onChange({ ...draft, time: { ...t, ...patch } })
  return (
    <div className="form">
      <Field label="What is it?" wide>
        <input value={t.label} onChange={(e) => set({ label: e.target.value })} placeholder="The bus" />
      </Field>
      <Field label="Time now">
        <input value={t.now} onChange={(e) => set({ now: e.target.value })} placeholder="14:05" />
      </Field>
      <Field label="Time it happens">
        <input value={t.target} onChange={(e) => set({ target: e.target.value })} placeholder="3:30 pm" />
      </Field>
    </div>
  )
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field${wide ? ' field-wide' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  )
}
