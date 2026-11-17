import { InferenceMode } from 'firebase/ai'

/**
 * The routing table: which job runs where, and why.
 *
 * This one object drives the model instances in `models.ts` AND the
 * "Where does this run?" panel in the UI, so what the app tells the user
 * can never drift from what the code does.
 */
export type RouteId = 'privatePhoto' | 'privateText' | 'consentPhoto' | 'text' | 'longText'

export interface Route {
  id: RouteId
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
    job: 'Read a photo',
    mode: InferenceMode.ONLY_ON_DEVICE,
    where: 'This device only',
    why: 'A photo of a bill, a payslip or a receipt is private. It is read here and never uploaded, and it works with no signal.',
    image: true,
  },
  privateText: {
    id: 'privateText',
    job: 'Read text while "Keep it on this device" is on',
    mode: InferenceMode.ONLY_ON_DEVICE,
    where: 'This device only',
    why: 'Pasted text from a bill or a bank message gets the same promise as a photo: it does not leave the device.',
    image: false,
  },
  consentPhoto: {
    id: 'consentPhoto',
    job: 'Read a photo on a device with no built-in model',
    mode: InferenceMode.ONLY_IN_CLOUD,
    where: 'Cloud, only after you say yes',
    why: 'Phones and older computers cannot run a model. The app asks before each photo is sent, instead of sending it silently.',
    image: true,
  },
  text: {
    id: 'text',
    job: 'Read a short sentence you type',
    mode: InferenceMode.PREFER_ON_DEVICE,
    where: 'This device first, cloud if needed',
    why: 'Free and private when the device can do it. Falls back to the cloud so it still works on any phone.',
    image: false,
  },
  longText: {
    id: 'longText',
    job: 'Read a long pasted document',
    mode: InferenceMode.PREFER_IN_CLOUD,
    where: 'Cloud first, this device if offline',
    why: 'The on-device model can only hold a few thousand words. Long text goes to the larger cloud model, and still works offline on-device with the start of the text.',
    image: false,
  },
}

/** Text longer than this is routed to `longText`. On-device context is small. */
export const LONG_TEXT = 3000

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
