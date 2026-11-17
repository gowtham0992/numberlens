import type { Situation } from '../engine/engine'
import { toSituation } from '../engine/interpret'
import { fileToPart, READ_INSTRUCTION, run, type Source } from './models'

export interface ReadResult {
  situation: Situation | null
  source: Source
}

function nowClock(): string {
  const d = new Date()
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Photo -> situation, on this device only. Throws DeviceModelMissing if it can't. */
export async function readPhotoOnDevice(photo: Blob): Promise<ReadResult> {
  const answer = await run('readPhoto', [READ_INSTRUCTION, await fileToPart(photo)])
  return { situation: toSituation(answer.text, nowClock()), source: answer.source }
}

/** Photo -> situation in the cloud. Only call after the user agreed for THIS photo. */
export async function readPhotoInCloud(photo: Blob): Promise<ReadResult> {
  const answer = await run('readPhotoWithConsent', [READ_INSTRUCTION, await fileToPart(photo)])
  return { situation: toSituation(answer.text, nowClock()), source: answer.source }
}

export async function readText(input: string): Promise<ReadResult> {
  const answer = await run('readText', [`${READ_INSTRUCTION}\n\nTEXT:\n${input.slice(0, 4000)}`])
  return { situation: toSituation(answer.text, nowClock()), source: answer.source }
}
