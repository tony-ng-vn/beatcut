// Message contract between exportVideo (main thread) and export.worker.
// Plain data plus transferables only; nothing here imports mediabunny.
import type { CutPlan } from '../types'

// A PhotoAsset rebuilt inside the worker. The bitmap is transferred, not cloned again.
export interface WorkerPhoto {
  id: string
  width: number
  height: number
  bitmap: ImageBitmap
}

// Audio already sliced to the trim window on the main thread, sent as planar Float32
// channel buffers. AudioBuffer itself is not transferable and Web Audio is unavailable
// in workers, so we ship raw PCM and rebuild samples via mediabunny AudioSampleSource.
export interface WorkerAudio {
  channelData: Float32Array[]
  sampleRate: number
}

export interface StartMessage {
  type: 'start'
  plan: CutPlan
  photos: WorkerPhoto[]
  audio: WorkerAudio
}

export interface ProgressMessage {
  type: 'progress'
  fraction: number
}

export interface DoneMessage {
  type: 'done'
  buffer: ArrayBuffer
}

export interface ErrorMessage {
  type: 'error'
  message: string
}

export type WorkerOutMessage = ProgressMessage | DoneMessage | ErrorMessage
