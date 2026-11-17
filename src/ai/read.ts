import type { Ymd } from '../engine/engine'
import { toReading, type Reading } from '../engine/interpret'
import { fileToPart, READ_INSTRUCTION, run, runForced, type Source } from './models'
import type { RouteId } from './routes'

export interface ReadResult {
  reading: Reading | null
  source: Source
  route: RouteId
}

/** What the person has chosen and what this device can do. Together they pick the route. */
export interface Situation {
  /** the "Keep it on this device" switch */
  keepOnDevice: boolean
  /** the built-in model is downloaded and ready */
  deviceReady: boolean
}

export function today(): Ymd {
  const d = new Date()
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }
}

/** On-device context is small; a few thousand characters is far more than any price tag, receipt or bill needs. */
const MAX_TEXT = 3500
const textPrompt = (input: string) => `${READ_INSTRUCTION}\n\nNow read this:\n${input.slice(0, MAX_TEXT)}`
const PHOTO_PROMPT = `${READ_INSTRUCTION}\n\nNow read the photo.`

/** Thrown when a photo can only be read in the cloud and the person has not agreed for this photo yet. */
export class NeedsConsent extends Error {
  constructor() {
    super('Reading this photo needs the cloud')
  }
}

/**
 * Photo -> reading. Private: this device only. Not private on a capable
 * device: cloud first, device with no signal. No built-in model: stops and
 * asks (NeedsConsent) rather than uploading.
 */
export async function readPhoto(photo: Blob, s: Situation): Promise<ReadResult> {
  if (!s.keepOnDevice && !s.deviceReady) throw new NeedsConsent()
  const route: RouteId = s.keepOnDevice ? 'privatePhoto' : 'fastPhoto'
  const answer = await run(route, [PHOTO_PROMPT, await fileToPart(photo)])
  return { reading: toReading(answer.text, today(), 'photo'), source: answer.source, route }
}

/** Photo -> reading in the cloud. Only call after the person agreed for THIS photo. */
export async function readPhotoInCloud(photo: Blob): Promise<ReadResult> {
  const answer = await run('consentPhoto', [PHOTO_PROMPT, await fileToPart(photo)])
  return { reading: toReading(answer.text, today(), 'photo'), source: answer.source, route: 'consentPhoto' }
}

export async function readText(input: string, s: Situation): Promise<ReadResult> {
  const route: RouteId = s.keepOnDevice ? 'privateText' : s.deviceReady ? 'fastText' : 'text'
  const answer = await run(route, [textPrompt(input)])
  return { reading: toReading(answer.text, today()), source: answer.source, route }
}

/** Evaluation page only: read on one named path so the two can be compared. */
export async function readForced(where: Source, input: { text: string } | { photo: Blob }): Promise<{ raw: string; reading: Reading | null }> {
  const answer = 'text' in input
    ? await runForced(where, [textPrompt(input.text)], false)
    : await runForced(where, [PHOTO_PROMPT, await fileToPart(input.photo)], true)
  return { raw: answer.text, reading: toReading(answer.text, today(), 'text' in input ? 'text' : 'photo') }
}
