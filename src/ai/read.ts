import type { Ymd } from '../engine/engine'
import { toReading, type Reading } from '../engine/interpret'
import { fileToPart, READ_INSTRUCTION, run, runForced, type Source } from './models'
import { LONG_TEXT, type RouteId } from './routes'

export interface ReadResult {
  reading: Reading | null
  source: Source
  route: RouteId | 'eval'
}

export function today(): Ymd {
  const d = new Date()
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }
}

const textPrompt = (input: string) => `${READ_INSTRUCTION}\n\nNow read this:\n${input}`
const PHOTO_PROMPT = `${READ_INSTRUCTION}\n\nNow read the photo.`

/** Photo -> reading, on this device only. Throws DeviceModelMissing if it can't; nothing is uploaded. */
export async function readPhotoOnDevice(photo: Blob): Promise<ReadResult> {
  const answer = await run('privatePhoto', [PHOTO_PROMPT, await fileToPart(photo)])
  return { reading: toReading(answer.text, today(), 'photo'), source: answer.source, route: 'privatePhoto' }
}

/** Photo -> reading in the cloud. Only call after the user agreed for THIS photo. */
export async function readPhotoInCloud(photo: Blob): Promise<ReadResult> {
  const answer = await run('consentPhoto', [PHOTO_PROMPT, await fileToPart(photo)])
  return { reading: toReading(answer.text, today(), 'photo'), source: answer.source, route: 'consentPhoto' }
}

/**
 * Text -> reading. `keepOnDevice` is the person's "Keep it on this device"
 * switch: when on, the text is never sent anywhere. Otherwise short text
 * prefers the device and long text prefers the larger cloud model.
 */
export async function readText(input: string, keepOnDevice: boolean): Promise<ReadResult> {
  const route: RouteId = keepOnDevice ? 'privateText' : input.length > LONG_TEXT ? 'longText' : 'text'
  // On-device context is small: a private or offline read gets the start of a long text.
  const body = route === 'longText' ? input.slice(0, 30_000) : input.slice(0, 4000)
  const answer = await run(route, [textPrompt(body)])
  return { reading: toReading(answer.text, today()), source: answer.source, route }
}

/** Evaluation page only: read on one named path so the two can be compared. */
export async function readForced(where: Source, input: { text: string } | { photo: Blob }): Promise<{ raw: string; reading: Reading | null }> {
  const answer = 'text' in input
    ? await runForced(where, [textPrompt(input.text)], false)
    : await runForced(where, [PHOTO_PROMPT, await fileToPart(input.photo)], true)
  return { raw: answer.text, reading: toReading(answer.text, today(), 'text' in input ? 'text' : 'photo') }
}
