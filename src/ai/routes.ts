import { InferenceMode } from 'firebase/ai'

/**
 * The routing table: which job runs where, and why.
 *
 * This one object drives the model instances in `models.ts` AND the
 * "Where does this run?" panel in the UI, so what the app tells the user
 * can never drift from what the code does.
 */
export type RouteId = 'readPhoto' | 'readPhotoWithConsent' | 'readText'

export interface Route {
  id: RouteId
  job: string
  mode: InferenceMode
  where: string
  why: string
}

export const ROUTES: Record<RouteId, Route> = {
  readPhoto: {
    id: 'readPhoto',
    job: 'Read numbers from a photo',
    mode: InferenceMode.ONLY_ON_DEVICE,
    where: 'This device only',
    why: 'Payslips, bank screens and prescriptions are private. The photo never leaves your device, and it works with no signal.',
  },
  readPhotoWithConsent: {
    id: 'readPhotoWithConsent',
    job: 'Read a photo when this device has no built-in model',
    mode: InferenceMode.ONLY_IN_CLOUD,
    where: 'Cloud, only after you say yes',
    why: 'Some devices cannot run a model. We ask before each photo is sent, instead of sending it silently.',
  },
  readText: {
    id: 'readText',
    job: 'Read numbers from text you type or paste',
    mode: InferenceMode.PREFER_ON_DEVICE,
    where: 'This device first, cloud if needed',
    why: 'Fast and free on-device. Falls back to the cloud so it still works everywhere.',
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
