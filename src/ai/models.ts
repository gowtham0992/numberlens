import {
  getGenerativeModel, InferenceMode, InferenceSource, Schema,
  type GenerativeModel, type Part,
} from 'firebase/ai'
import { getFirebase, remoteString } from './firebase'
import { ROUTES, type RouteId } from './routes'

export type Source = 'device' | 'cloud'

export interface ModelAnswer {
  text: string
  source: Source
  route: RouteId
}

/** Is Chrome's built-in model API present at all? (Not in Safari, Firefox or mobile Chrome.) */
export function deviceModelPresent(): boolean {
  return typeof self !== 'undefined' && 'LanguageModel' in self
}

export type DeviceStatus = 'unavailable' | 'downloadable' | 'downloading' | 'available'

export async function deviceModelStatus(): Promise<DeviceStatus> {
  if (!deviceModelPresent()) return 'unavailable'
  try {
    const lm = (self as unknown as { LanguageModel: { availability(o?: object): Promise<DeviceStatus> } }).LanguageModel
    return await lm.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }] })
  } catch {
    return 'unavailable'
  }
}

// ---- what we ask the model to return when it reads numbers ----

const KINDS = ['discount', 'compare', 'total', 'time', 'none'] as const

/** JSON Schema for the on-device model (Prompt API `responseConstraint`). */
const READ_JSON_SCHEMA = {
  type: 'object',
  required: ['kind'],
  additionalProperties: false,
  properties: {
    kind: { type: 'string', enum: KINDS },
    label: { type: 'string' },
    currency: { type: 'string' },
    price: { type: 'string' },
    percentOff: { type: 'number' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['label', 'amount'],
        additionalProperties: false,
        properties: {
          label: { type: 'string' },
          amount: { type: 'string' },
          quantity: { type: 'number' },
          unit: { type: 'string' },
        },
      },
    },
    time: { type: 'string' },
  },
}

/** The same shape for the cloud model. */
const READ_CLOUD_SCHEMA = Schema.object({
  properties: {
    kind: Schema.enumString({ enum: [...KINDS] }),
    label: Schema.string(),
    currency: Schema.string(),
    price: Schema.string(),
    percentOff: Schema.number(),
    items: Schema.array({
      items: Schema.object({
        properties: {
          label: Schema.string(),
          amount: Schema.string(),
          quantity: Schema.number(),
          unit: Schema.string(),
        },
        optionalProperties: ['quantity', 'unit'],
      }),
    }),
    time: Schema.string(),
  },
  optionalProperties: ['label', 'currency', 'price', 'percentOff', 'items', 'time'],
})

export const READ_INSTRUCTION = `You copy numbers out of what you are shown. You never calculate.
Decide which ONE situation it is and return JSON:
- "discount": one price with a percent off. Give label, currency (ISO code like USD, GBP, EUR, INR), price exactly as written, percentOff.
- "compare": two offers of a similar product. Give currency and items: exactly two, each with label (a short name like "Small bag", not the weight), amount (price as written), quantity and unit (g, kg, ml, l, or "item").
- "total": a receipt, bill or list of prices. Give currency and items: each line's label and amount as written. Do NOT include subtotal, tax-inclusive total or change lines.
- "time": a departure or appointment time. Give label and time as written (like 14:05 or 2:05 pm).
- "none": no numbers a person would need help with.
Copy every figure exactly as printed. If a figure is unreadable, leave that item out. Never invent or work out a number.`

const cache = new Map<RouteId, GenerativeModel>()

function modelFor(route: RouteId): GenerativeModel {
  const hit = cache.get(route)
  if (hit) return hit
  const fb = getFirebase()
  if (!fb) throw new Error('Firebase is not configured')
  const model = getGenerativeModel(fb.ai, {
    mode: ROUTES[route].mode,
    inCloudParams: {
      model: remoteString('cloud_model'),
      generationConfig: { responseMimeType: 'application/json', responseSchema: READ_CLOUD_SCHEMA, temperature: 0 },
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: route === 'readPhoto'
          ? [{ type: 'text', languages: ['en'] }, { type: 'image' }]
          : [{ type: 'text', languages: ['en'] }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
      },
      promptOptions: { responseConstraint: READ_JSON_SCHEMA },
    },
  })
  cache.set(route, model)
  return model
}

/** Start the one-time on-device model download. Must be called from a click. */
export async function downloadDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  await modelFor('readPhoto').initializeDeviceModel(onProgress)
}

export class DeviceModelMissing extends Error {
  constructor() {
    super('This device has no built-in model')
  }
}

export async function run(route: RouteId, parts: Array<string | Part>): Promise<ModelAnswer> {
  const mode = ROUTES[route].mode
  // Guard for firebase-js-sdk#10635: ONLY_ON_DEVICE can silently go to the
  // cloud when the browser has no LanguageModel. For a privacy route that
  // would be a broken promise, so we refuse before the SDK is even called.
  if (mode === InferenceMode.ONLY_ON_DEVICE && !deviceModelPresent()) throw new DeviceModelMissing()

  const result = await modelFor(route).generateContent(parts)
  const source: Source = result.response.inferenceSource === InferenceSource.ON_DEVICE ? 'device' : 'cloud'

  // Belt and braces for the same bug: never show an answer that broke the route's promise.
  if (mode === InferenceMode.ONLY_ON_DEVICE && source !== 'device') throw new DeviceModelMissing()

  return { text: result.response.text(), source, route }
}

export async function fileToPart(file: Blob): Promise<Part> {
  const buf = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return { type: 'inlineData', inlineData: { data: btoa(binary), mimeType: file.type || 'image/jpeg' } }
}
