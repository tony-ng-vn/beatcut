import { OUT_WIDTH, OUT_HEIGHT, FPS, VIDEO_BITRATE } from '../constants'
import type { CutPlan, PhotoAsset } from '../types'
import { sliceChannelData } from './audioSlice'
import type { StartMessage, WorkerOutMessage, WorkerPhoto } from './workerMessages'

export interface ExportVideoOpts {
  plan: CutPlan
  photos: PhotoAsset[]
  audio: AudioBuffer
  trimStart: number
  trimEnd: number
  onProgress: (fraction: number) => void
  // Aborting terminates the encode worker immediately; without it a superseded
  // export keeps burning CPU for the full clip length.
  signal?: AbortSignal
}

export async function exportVideo(opts: ExportVideoOpts): Promise<Blob> {
  const { plan, photos, audio, trimStart, trimEnd, onProgress, signal } = opts
  if (signal?.aborted) throw new DOMException('export aborted', 'AbortError')

  // Clone bitmaps so transferring them to the worker does not neuter the caller's copies.
  const clones = await Promise.all(photos.map((p) => createImageBitmap(p.bitmap)))
  const workerPhotos: WorkerPhoto[] = photos.map((p, i) => ({
    id: p.id,
    width: p.width,
    height: p.height,
    bitmap: clones[i],
  }))

  const channels: Float32Array[] = []
  for (let ch = 0; ch < audio.numberOfChannels; ch++) {
    channels.push(audio.getChannelData(ch))
  }
  const sliced = sliceChannelData(channels, audio.sampleRate, trimStart, trimEnd)

  const worker = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' })

  return new Promise<Blob>((resolve, reject) => {
    const cleanup = () => {
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      cleanup()
      reject(new DOMException('export aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    worker.onmessage = (event: MessageEvent<WorkerOutMessage>) => {
      const msg = event.data
      switch (msg.type) {
        case 'progress':
          onProgress(msg.fraction)
          break
        case 'done':
          onProgress(1)
          cleanup()
          resolve(new Blob([msg.buffer], { type: 'video/mp4' }))
          break
        case 'error':
          cleanup()
          reject(new Error(`export failed: ${msg.message}`))
          break
      }
    }

    worker.onerror = (event: ErrorEvent) => {
      cleanup()
      reject(new Error(`export worker crashed: ${event.message}`))
    }

    const message: StartMessage = {
      type: 'start',
      plan,
      photos: workerPhotos,
      audio: { channelData: sliced, sampleRate: audio.sampleRate },
    }
    const transfer: Transferable[] = [
      ...clones,
      ...sliced.map((c) => c.buffer as ArrayBuffer),
    ]
    worker.postMessage(message, transfer)
  })
}

// Whether this browser can encode the mp4 (H.264/AVC) we produce at output resolution.
// High profile level 4.2 comfortably covers 1080x1920@30 so a marginal level string does
// not yield a false negative on a machine mediabunny would actually encode on.
// Future fallback (not implemented in v1): webm/VP9 when avc is unsupported.
export async function canExportMp4(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false
  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: 'avc1.64002A',
      width: OUT_WIDTH,
      height: OUT_HEIGHT,
      bitrate: VIDEO_BITRATE,
      framerate: FPS,
    })
    return support.supported === true
  } catch {
    return false
  }
}
