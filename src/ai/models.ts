import {
  getGenerativeModel, InferenceMode, InferenceSource, Schema,
  type GenerativeModel, type Part,
} from 'firebase/ai'
import { getFirebase, remoteString, whenRemoteReady } from './firebase'
import { isNative, nativeDownload, nativeGenerate, nativeStatus } from './native'
import { ROUTES, type RouteId } from './routes'

export type Source = 'device' | 'cloud'

export interface ModelAnswer {
  text: string
  source: Source
}

/** Is Chrome's built-in model API present at all? (Not in Safari, Firefox or mobile Chrome.) */
export function deviceModelPresent(): boolean {
  // In the Android app the phone's own model is asked for through the native SDK, so the question is settled there.
  return isNative() || (typeof self !== 'undefined' && 'LanguageModel' in self)
}

export type DeviceStatus = 'unavailable' | 'downloadable' | 'downloading' | 'available'

export async function deviceModelStatus(): Promise<DeviceStatus> {
  if (isNative()) return nativeStatus().catch(() => 'unavailable' as const)
  if (!deviceModelPresent()) return 'unavailable'
  try {
    const lm = (self as unknown as { LanguageModel: { availability(o?: object): Promise<DeviceStatus> } }).LanguageModel
    return await lm.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }] })
  } catch {
    return 'unavailable'
  }
}

// ---- what the model is asked to return ----
//
// One flat object. Every field has a distinct name and a description saying
// which situation it belongs to, because an earlier version with a generic
// "time" field had the cloud model filing "30% off" under it.

const KINDS = ['discount', 'compare', 'total', 'time', 'bill', 'none'] as const

const FIELD = {
  kind: 'Which ONE situation this is.',
  currency: 'ISO currency code seen (USD, GBP, EUR, INR, JPY, CAD, AUD). Empty string if no currency is shown.',
  label: 'Short name of the thing: the product, the bus, or who the bill is from.',
  price: 'discount only: the ORIGINAL price before the discount, digits as written, e.g. "40.00".',
  percentOff: 'discount only: the percent taken off, as a number. "30% off" is 30. 0 if no percent is printed.',
  salePrice: 'discount only: the NEW lower price, when a label prints both an old price and a new one ("was $16, now $11" is "11"). Otherwise empty.',
  items: 'compare: exactly two options. total: one entry per line bought.',
  itemLabel: 'Name of this option or line. For compare, make the two names different.',
  itemAmount: 'The price of this option or line, digits as written.',
  itemQuantity: 'compare only: how much you get for that price. "500 g" is 500. "3 for $5" is 3. "$1.89 each" is 1.',
  itemUnit: 'compare only: the unit of the quantity: g, kg, oz, lb, ml, l, fl oz, or item.',
  printedTotal: 'total only: the FINAL total printed on a receipt, after tax (not the subtotal). Empty if none is printed.',
  moneyInHand: 'total only: the money the person SAYS they have, e.g. "I have $25" is "25". Empty unless they say so; never copy a total here.',
  targetTime: 'time only: the clock time something happens, as written, e.g. "5:45 pm" or "17:45".',
  nowTime: 'time only: the current clock time, ONLY if the text states it ("it is 4:10 pm now"). Otherwise empty.',
  amountDue: 'bill only: the amount to pay, digits as written.',
  dueDate: 'bill only: the date payment is due, as YYYY-MM-DD if the year is shown, otherwise as written.',
  minimumDue: 'bill only: the minimum payment allowed, if the bill prints one (credit card statements do). Otherwise empty.',
}

// Every field is REQUIRED on both paths. With optional fields the cloud model
// simply skipped ones it should have filled (currency, percentOff, nowTime);
// forcing each one makes it decide, and "" or 0 means "not there".

/** JSON Schema for the on-device model (Prompt API `responseConstraint`). */
const READ_JSON_SCHEMA = {
  type: 'object',
  required: ['kind', 'currency', 'label', 'price', 'percentOff', 'salePrice', 'items', 'printedTotal', 'moneyInHand', 'targetTime', 'nowTime', 'amountDue', 'dueDate', 'minimumDue'],
  additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: KINDS, description: FIELD.kind },
    currency: { type: 'string', description: FIELD.currency },
    label: { type: 'string', description: FIELD.label },
    price: { type: 'string', description: FIELD.price },
    percentOff: { type: 'number', description: FIELD.percentOff },
    salePrice: { type: 'string', description: FIELD.salePrice },
    items: {
      type: 'array',
      description: FIELD.items,
      items: {
        type: 'object',
        required: ['label', 'amount'],
        additionalProperties: false,
        properties: {
          label: { type: 'string', description: FIELD.itemLabel },
          amount: { type: 'string', description: FIELD.itemAmount },
          quantity: { type: 'number', description: FIELD.itemQuantity },
          unit: { type: 'string', description: FIELD.itemUnit },
        },
      },
    },
    printedTotal: { type: 'string', description: FIELD.printedTotal },
    moneyInHand: { type: 'string', description: FIELD.moneyInHand },
    targetTime: { type: 'string', description: FIELD.targetTime },
    nowTime: { type: 'string', description: FIELD.nowTime },
    amountDue: { type: 'string', description: FIELD.amountDue },
    dueDate: { type: 'string', description: FIELD.dueDate },
    minimumDue: { type: 'string', description: FIELD.minimumDue },
  },
}

/** The same shape, with the same descriptions, for the cloud model. */
const READ_CLOUD_SCHEMA = Schema.object({
  properties: {
    kind: Schema.enumString({ enum: [...KINDS], description: FIELD.kind }),
    currency: Schema.string({ description: FIELD.currency }),
    label: Schema.string({ description: FIELD.label }),
    price: Schema.string({ description: FIELD.price }),
    percentOff: Schema.number({ description: FIELD.percentOff }),
    salePrice: Schema.string({ description: FIELD.salePrice }),
    items: Schema.array({
      description: FIELD.items,
      items: Schema.object({
        properties: {
          label: Schema.string({ description: FIELD.itemLabel }),
          amount: Schema.string({ description: FIELD.itemAmount }),
          quantity: Schema.number({ description: FIELD.itemQuantity }),
          unit: Schema.string({ description: FIELD.itemUnit }),
        },
        optionalProperties: ['quantity', 'unit'],
      }),
    }),
    printedTotal: Schema.string({ description: FIELD.printedTotal }),
    moneyInHand: Schema.string({ description: FIELD.moneyInHand }),
    targetTime: Schema.string({ description: FIELD.targetTime }),
    nowTime: Schema.string({ description: FIELD.nowTime }),
    amountDue: Schema.string({ description: FIELD.amountDue }),
    dueDate: Schema.string({ description: FIELD.dueDate }),
    minimumDue: Schema.string({ description: FIELD.minimumDue }),
  },
  propertyOrdering: ['kind', 'currency', 'label', 'price', 'percentOff', 'salePrice', 'items', 'printedTotal', 'moneyInHand', 'targetTime', 'nowTime', 'amountDue', 'dueDate', 'minimumDue'],
})


const BLANK = { kind: 'none', currency: '', label: '', price: '', percentOff: 0, salePrice: '', items: [], printedTotal: '', moneyInHand: '', targetTime: '', nowTime: '', amountDue: '', dueDate: '', minimumDue: '' }
const example = (said: string, o: object) => `"${said}" -> ${JSON.stringify({ ...BLANK, ...o })}`
// Only the first example is also an evaluation case (it is the app's own
// placeholder text and has to work). The rest are deliberately different
// from every case in src/eval/cases.ts, so the evaluation is held out.
const EXAMPLES = [
  example('Jacket was $40, now 30% off', { kind: 'discount', label: 'Jacket', currency: 'USD', price: '40', percentOff: 30 }),
  example('Tissues: was $9, now $6', { kind: 'discount', label: 'Tissues', currency: 'USD', price: '9', salePrice: '6' }),
  example('Lemonade 1.5 L €1.85', { kind: 'total', currency: 'EUR', items: [{ label: 'Lemonade 1.5 L', amount: '1.85' }] }),
  example('Headphones €60, 20% off today', { kind: 'discount', label: 'Headphones', currency: 'EUR', price: '60', percentOff: 20 }),
  example('400 g oats for £1.60 or 1 kg for £3.10', { kind: 'compare', currency: 'GBP', items: [{ label: '400 g oats', amount: '1.60', quantity: 400, unit: 'g' }, { label: '1 kg oats', amount: '3.10', quantity: 1, unit: 'kg' }] }),
  example('Soap 4 for $6 or $1.75 each', { kind: 'compare', currency: 'USD', items: [{ label: '4 pack', amount: '6', quantity: 4, unit: 'item' }, { label: 'Single', amount: '1.75', quantity: 1, unit: 'item' }] }),
  example('Tea $2.80, muffin $3.40. I have $10.', { kind: 'total', currency: 'USD', items: [{ label: 'Tea', amount: '2.80' }, { label: 'Muffin', amount: '3.40' }], moneyInHand: '10' }),
  example('The film starts at 7:20 pm, it is 6:05 pm now', { kind: 'time', label: 'Film', targetTime: '7:20 pm', nowTime: '6:05 pm' }),
  example('Coach leaves 08:10', { kind: 'time', label: 'Coach', targetTime: '08:10' }),
  example('Gas bill: amount due $61.30 by 5 December 2026', { kind: 'bill', label: 'Gas bill', currency: 'USD', amountDue: '61.30', dueDate: '2026-12-05' }),
].join('\n')

export const READ_INSTRUCTION = `You copy numbers out of what you are shown. You never calculate and never invent a number.
Pick the ONE situation it is and fill only that situation's fields:

discount - a price that has been reduced: a percent off, or an old price next to a new one. Fields: label, currency, price (the price BEFORE the discount), percentOff, salePrice.
compare - two offers of a similar product, to see which is cheaper. Fields: currency, items (exactly two: label, amount, quantity, unit).
total - a receipt, a list of prices to add up, or ONE price tag or shelf label showing a single price (one item). Fields: currency, items (label, amount for each line bought), printedTotal, moneyInHand.
time - when something leaves, starts or happens. Fields: label, targetTime, nowTime.
bill - a bill, invoice or letter asking for one payment by a date. Fields: label, currency, amountDue, dueDate, minimumDue.
none - nothing a person would need help with.

Rules: copy every figure exactly as written. Fill EVERY field: use "" (or 0 for percentOff, [] for items) for a field that does not apply or cannot be read. Always give the currency when a currency sign or code is shown ($ alone is USD). For total, list the things bought, and list any tax or tip line as an item too; do NOT list subtotal, total, cash, card or change lines as items. printedTotal is the FINAL amount to pay, after tax, never the subtotal. A line like '2 x Latte à 4.50 ... 9.00' costs 9.00: give the line's own total (usually the last number on the line), not the price of one. '3 for $5' or '2 for £3' is a multi-buy price: that is compare (quantity 3, unit item), never discount. A label with just one price is total with one item, not none.

Examples:
${EXAMPLES}`

// ---- model instances ----


const cache = new Map<string, GenerativeModel>()

function build(mode: InferenceMode, image: boolean): GenerativeModel {
  const fb = getFirebase()
  if (!fb) throw new Error('Firebase is not configured')
  // The cloud model name is read fresh each time and is part of the cache
  // key, so a Remote Config change takes effect on the next read.
  const cloudModel = remoteString('cloud_model')
  const key = `${mode}|${image}|${cloudModel}`
  const hit = cache.get(key)
  if (hit) return hit
  const model = getGenerativeModel(fb.ai, {
    mode,
    inCloudParams: {
      model: cloudModel,
      generationConfig: { responseMimeType: 'application/json', responseSchema: READ_CLOUD_SCHEMA, temperature: 0 },
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: image
          ? [{ type: 'text', languages: ['en'] }, { type: 'image' }]
          : [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
      promptOptions: { responseConstraint: READ_JSON_SCHEMA },
    },
  })
  cache.set(key, model)
  return model
}

/**
 * Start the one-time on-device model download. Must be called from a click.
 * Warms both the photo session and the text session so neither stalls later.
 */
export async function downloadDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  if (isNative()) return nativeDownload(onProgress)
  await build(InferenceMode.ONLY_ON_DEVICE, true).initializeDeviceModel(onProgress)
  await build(InferenceMode.ONLY_ON_DEVICE, false).initializeDeviceModel()
}

/** A failure with a plain explanation that can be shown to the person as it is. */
export class ReadProblem extends Error {}

/** Thrown when a route promised on-device only and the device cannot do it. Nothing was sent anywhere. */
export class DeviceModelMissing extends Error {
  constructor() {
    super('This device has no built-in model')
  }
}

async function generate(mode: InferenceMode, image: boolean, parts: Array<string | Part>): Promise<ModelAnswer> {
  if (isNative()) {
    // A read that can reach the cloud waits (briefly) for Remote Config, the same as on the web.
    if (mode !== InferenceMode.ONLY_ON_DEVICE) await whenRemoteReady()
    return generateNative(mode, parts)
  }
  // Guard for firebase-js-sdk#10635: ONLY_ON_DEVICE can silently go to the
  // cloud when the browser cannot serve the request itself. For a privacy route
  // that would be a broken promise, so we refuse before the SDK is even called.
  // The browser having the API is not enough: the model has to be downloaded and
  // ready, or the private text could be on the network before we see the answer.
  if (mode === InferenceMode.ONLY_ON_DEVICE && (await deviceModelStatus()) !== 'available') throw new DeviceModelMissing()
  // Only the cloud path reads Remote Config (the model name). An on-device read must not wait on the network.
  if (mode !== InferenceMode.ONLY_ON_DEVICE) await whenRemoteReady()

  const result = await build(mode, image).generateContent(parts)
  const source: Source = result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'device' : 'cloud'

  // Belt and braces for the same bug: never show an answer that broke the route's promise.
  if (mode === InferenceMode.ONLY_ON_DEVICE && source !== 'device') throw new DeviceModelMissing()

  return { text: result.response.text(), source }
}

/** The same read, run by the Android app's Firebase AI Logic SDK instead of the web one. */
async function generateNative(mode: InferenceMode, parts: Array<string | Part>): Promise<ModelAnswer> {
  const prompt = parts.filter((p): p is string => typeof p === 'string').join('\n')
  const photo = parts.find((p): p is Part => typeof p !== 'string')
  const imageBase64 = photo && 'inlineData' in photo ? photo.inlineData.data : undefined
  // On Android the output is constrained to the same shape by a schema generated in Kotlin (Reading.kt),
  // where fields that do not apply are simply left out. That also keeps the on-device answer short.
  const compact = `${prompt}\n\nLeave out any field that does not apply.`
  const reply = await nativeGenerate(mode, remoteString('cloud_model'), compact, imageBase64)
  if (!reply.ok || reply.text === undefined) {
    if (reply.error === 'device_missing') throw new DeviceModelMissing()
    if (reply.error === 'not_foreground') throw new ReadProblem('Keep NumberLens open on the screen while it reads, then try again.')
    if (reply.error === 'photo_unreadable') throw new ReadProblem('That photo could not be opened. Try taking it again.')
    throw new Error(reply.error ?? 'The read failed')
  }
  const source: Source = reply.source === 'device' ? 'device' : 'cloud'
  // The same promise as on the web: an on-device-only read must never be shown if it came from anywhere else.
  if (mode === InferenceMode.ONLY_ON_DEVICE && source !== 'device') throw new DeviceModelMissing()
  return { text: reply.text, source }
}

export function run(route: RouteId, parts: Array<string | Part>): Promise<ModelAnswer> {
  return generate(ROUTES[route].mode, ROUTES[route].image, parts)
}

/** For the evaluation page only: force a path regardless of the routing table. */
export function runForced(where: Source, parts: Array<string | Part>, image: boolean): Promise<ModelAnswer> {
  return generate(where === 'device' ? InferenceMode.ONLY_ON_DEVICE : InferenceMode.ONLY_IN_CLOUD, image, parts)
}

// ---- photos ----

/**
 * Shrink and re-encode a photo before it goes to any model.
 *
 * A phone photo is 5-15 MB and may be HEIC or WebP; the on-device adapter
 * only accepts JPEG and PNG, and nobody should upload 15 MB to read a price
 * tag. Everything becomes a JPEG no larger than 1600 px on its long side,
 * which keeps small print legible.
 */
export async function preparePhoto(file: Blob, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not prepare the photo'))), 'image/jpeg', 0.9))
}

export async function fileToPart(file: Blob): Promise<Part> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return { type: 'inlineData', inlineData: { data: btoa(binary), mimeType: file.type || 'image/jpeg' } }
}
