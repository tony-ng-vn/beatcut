import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  CanvasSource,
  AudioSampleSource,
  AudioSample,
  canEncodeAudio,
} from 'mediabunny'
import { OUT_WIDTH, OUT_HEIGHT, FPS, VIDEO_BITRATE, AUDIO_BITRATE } from '../constants'
import type { PhotoAsset } from '../types'
import { renderFrame } from '../render/renderFrame'
import { totalFrames, frameTimestamp, segmentStartFrames } from './frameMath'
import type { StartMessage, WorkerAudio, WorkerOutMessage } from './workerMessages'

// Minimal dedicated-worker global typing. The project's tsconfig omits the WebWorker
// lib, so DedicatedWorkerGlobalScope is not declared; this covers exactly what we use.
interface WorkerScope {
  postMessage(message: WorkerOutMessage, transfer: Transferable[]): void
  onmessage: ((event: MessageEvent) => void) | null
}
const scope = self as unknown as WorkerScope

// One canvas for the whole export. renderFrame draws directly onto it at output size.
const canvas = new OffscreenCanvas(OUT_WIDTH, OUT_HEIGHT)
const ctx = canvas.getContext('2d')

// One audio sample per ~1 second: gives real per-add() backpressure and stays well
// under any single-sample size ceiling, while keeping the planar copy cheap.
const AUDIO_CHUNK_SECONDS = 1

scope.onmessage = (event: MessageEvent) => {
  const data = event.data as StartMessage
  if (data.type !== 'start') return
  run(data).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    scope.postMessage({ type: 'error', message }, [])
  })
}

async function run(msg: StartMessage): Promise<void> {
  if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable')

  const { plan, photos: workerPhotos, audio } = msg
  const photos: PhotoAsset[] = workerPhotos.map((p) => ({
    id: p.id,
    bitmap: p.bitmap,
    width: p.width,
    height: p.height,
  }))

  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat(), target })

  const videoSource = new CanvasSource(canvas, { codec: 'avc', bitrate: VIDEO_BITRATE })
  output.addVideoTrack(videoSource, { frameRate: FPS })

  // Firefox/Linux lack a native AAC encoder; register the wasm fallback on demand.
  if (!(await canEncodeAudio('aac'))) {
    const { registerAacEncoder } = await import('@mediabunny/aac-encoder')
    registerAacEncoder()
  }
  const audioSource = new AudioSampleSource({ codec: 'aac', bitrate: AUDIO_BITRATE })
  output.addAudioTrack(audioSource)

  await output.start()

  const frames = totalFrames(plan.duration, FPS)
  const keyFrames = segmentStartFrames(plan, FPS)
  let lastPercent = -1
  for (let i = 0; i < frames; i++) {
    renderFrame(ctx, plan, photos, frameTimestamp(i, FPS))
    // awaiting add() is the backpressure mechanism; keyframe at each cut for clean seeking.
    await videoSource.add(i / FPS, 1 / FPS, keyFrames.has(i) ? { keyFrame: true } : undefined)
    const percent = Math.floor(((i + 1) / frames) * 100)
    if (percent > lastPercent) {
      lastPercent = percent
      scope.postMessage({ type: 'progress', fraction: (i + 1) / frames }, [])
    }
  }
  videoSource.close()

  await addAudio(audioSource, audio)
  audioSource.close()

  await output.finalize()
  const buffer = target.buffer
  if (!buffer) throw new Error('export produced no output buffer')
  scope.postMessage({ type: 'done', buffer }, [buffer])
}

// Encodes the sliced PCM as f32-planar AudioSamples. mediabunny expects planar data as
// the channel planes concatenated end to end ([ch0 all frames][ch1 all frames]...),
// which matches how it reads plane ch at offset (ch*numFrames + i).
async function addAudio(source: AudioSampleSource, audio: WorkerAudio): Promise<void> {
  const { channelData, sampleRate } = audio
  const numberOfChannels = channelData.length
  if (numberOfChannels === 0) return

  const totalSamples = channelData[0].length
  const chunkFrames = Math.max(1, Math.round(AUDIO_CHUNK_SECONDS * sampleRate))

  for (let start = 0; start < totalSamples; start += chunkFrames) {
    const frameCount = Math.min(chunkFrames, totalSamples - start)
    const planar = new Float32Array(frameCount * numberOfChannels)
    for (let ch = 0; ch < numberOfChannels; ch++) {
      planar.set(channelData[ch].subarray(start, start + frameCount), ch * frameCount)
    }
    const sample = new AudioSample({
      format: 'f32-planar',
      sampleRate,
      numberOfChannels,
      timestamp: start / sampleRate,
      data: planar,
    })
    // awaiting respects encoder/writer backpressure just like the video path.
    await source.add(sample)
    sample.close()
  }
}
