import { InferenceMode } from 'firebase/ai'

/**
 * The routing table: which job runs where, and why.
 *
 * This one object drives the model calls in `read.ts` AND the "How it works"
 * panel in the UI, so what the app tells the user can never drift from what
 * the code does. Each route is here because the product needs it; an earlier
 * "long document" route was removed because nothing in the app needed it.
 */
export type RouteId = 'privatePhoto' | 'privateText' | 'fastPhoto' | 'fastText' | 'consentPhoto' | 'text'

export interface Route {
  id: RouteId
  when: string
  job: string
  mode: InferenceMode
  where: string
  why: string
  /** does this route take an image? decides what the on-device session is created for */
  image: boolean
}

export const ROUTES: Record<RouteId, Route> = {
  privatePhoto: {
    id: 'privatePhoto',
    when: '"Keep it on this device" is on',
    job: 'Read a photo',
    mode: InferenceMode.ONLY_ON_DEVICE,
    where: 'This device only',
    why: 'A photo of a bill, a payslip or a receipt is private. It is read here and never uploaded, and it works with no signal.',
    image: true,
  },
  privateText: {
    id: 'privateText',
    when: '"Keep it on this device" is on',
    job: 'Read what you type or paste',
    mode: InferenceMode.ONLY_ON_DEVICE,
    where: 'This device only',
    why: 'Text pasted from a bill or a bank message gets the same promise as a photo: it does not leave the device.',
    image: false,
  },
  fastPhoto: {
    id: 'fastPhoto',
    when: 'The switch is off, on a device that can read by itself',
    job: 'Read a photo',
    mode: InferenceMode.PREFER_IN_CLOUD,
    where: 'Cloud first, this device with no signal',
    why: 'You said this one is not private, so it takes the faster, more accurate path: about 2 seconds instead of 7 in our tests. With no signal it is still read on the device.',
    image: true,
  },
  fastText: {
    id: 'fastText',
    when: 'The switch is off, on a device that can read by itself',
    job: 'Read what you type or paste',
    mode: InferenceMode.PREFER_IN_CLOUD,
    where: 'Cloud first, this device with no signal',
    why: 'Same trade as a photo: faster when online, and it still works offline.',
    image: false,
  },
  consentPhoto: {
    id: 'consentPhoto',
    when: 'The device cannot read by itself (phones, older computers)',
    job: 'Read a photo',
    mode: InferenceMode.ONLY_IN_CLOUD,
    where: 'Cloud, only after you say yes',
    why: 'The app asks before each photo is sent, instead of sending it silently.',
    image: true,
  },
  text: {
    id: 'text',
    when: 'The device cannot read by itself yet',
    job: 'Read what you type',
    mode: InferenceMode.PREFER_ON_DEVICE,
    where: 'This device if it can, else cloud',
    why: 'If the built-in model finishes downloading while you use the app, the next read stays on the device with no change on your side.',
    image: false,
  },
}

/** Jobs that never touch a model at all. Shown in the same panel. */
export const NO_MODEL_JOBS = [
  {
    job: 'All the sums',
    where: 'Plain code, no AI',
    why: 'Small models get arithmetic wrong, and you should never have to check a machine’s maths. Every figure is computed by tested code.',
  },
  {
    job: 'The words of the answer',
    where: 'Plain code, no AI',
    why: 'We tried letting a model rephrase the answer. On-device it attached a correct figure to the wrong thing, so every sentence is now built by code.',
  },
]
