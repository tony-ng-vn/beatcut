import type { BeatAnalysis } from '../types'
import { AUDIO_SAMPLE_RATE } from '../constants'
import { guess } from 'web-audio-beat-detector'
import { findDownbeatPhase } from './downbeat'
import type { AnalyzeResult } from './analysisMessages'
import {
  GRID_CONFIDENCE,
  buildGrid,
  essentiaConfidence,
  octaveNormalize,
  ticksAreDegenerate,
} from './tempo'

// Trackers are unreliable below ~10s; short clips go straight to the grid fallback.
const MIN_TRACK_S = 10
// Bound each detector so a stuck worker cannot hang the whole pipeline.
const WORKER_TIMEOUT_MS = 20000
// Cross-check agreement threshold: essentia vs guess within 5% counts as a match.
const AGREEMENT_TOL = 0.05

async function resampleMono(audio: AudioBuffer): Promise<Float32Array> {
  // Decode is pinned to AUDIO_SAMPLE_RATE upstream, so the common case is a plain
  // downmix; the OfflineAudioContext render is only needed for a genuine resample.
  if (audio.sampleRate === AUDIO_SAMPLE_RATE) {
    const mono = new Float32Array(audio.length)
    for (let ch = 0; ch < audio.numberOfChannels; ch++) {
      const data = audio.getChannelData(ch)
      for (let i = 0; i < data.length; i++) mono[i] += data[i]
    }
    if (audio.numberOfChannels > 1) {
      for (let i = 0; i < mono.length; i++) mono[i] /= audio.numberOfChannels
    }
    return mono
  }
  const frames = Math.ceil(audio.duration * AUDIO_SAMPLE_RATE)
  const ctx = new OfflineAudioContext(1, frames, AUDIO_SAMPLE_RATE)
  const src = ctx.createBufferSource()
  src.buffer = audio
  src.connect(ctx.destination)
  src.start()
  const rendered = await ctx.startRendering()
  return rendered.getChannelData(0)
}

// A rejected promise here must terminate the worker either way; withTimeout supplies
// the deadline, this wrapper supplies the cleanup.
function runEssentia(pcm: Float32Array): Promise<{ bpm: number; ticks: number[] }> {
  const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
  const result = new Promise<{ bpm: number; ticks: number[] }>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as AnalyzeResult
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.onerror = (event: ErrorEvent) => {
      reject(new Error(event.message || 'essentia worker error'))
    }
    // Send the worker its own copy so we keep pcm on the main thread for the downbeat
    // heuristic; transferring the copy's buffer keeps this zero-extra-retention.
    const copy = pcm.slice()
    worker.postMessage({ pcm: copy }, { transfer: [copy.buffer] })
  })
  return withTimeout(result, WORKER_TIMEOUT_MS, 'essentia worker timeout').finally(() =>
    worker.terminate(),
  )
}

// guess() spins its own internal worker with no timeout or cancel handle of its own,
// so a deadlock there would hang analyzeBeats forever. We cannot terminate that worker,
// but racing a timeout lets the pipeline give up and fall through to the other detector.
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

// web-audio-beat-detector's guess() types only expose { bpm, offset }, but at runtime it
// also returns the unrounded tempo, which we use for a drift-free fallback grid.
async function crossCheck(
  audio: AudioBuffer,
): Promise<{ bpm: number; offset: number; tempo: number } | null> {
  try {
    const result = await withTimeout(guess(audio), WORKER_TIMEOUT_MS, 'cross-check timeout')
    return result as { bpm: number; offset: number; tempo: number }
  } catch {
    // guess throws on silence / no detectable beats (or we timed out); treat as "no cross-check".
    return null
  }
}

export async function analyzeBeats(audio: AudioBuffer): Promise<BeatAnalysis> {
  const duration = audio.duration
  const pcm = await resampleMono(audio)

  // Both detectors run in their own workers; run them concurrently so the user waits
  // for the slower one, not the sum of both.
  const fallbackPromise = crossCheck(audio)
  const essentiaPromise =
    duration >= MIN_TRACK_S ? runEssentia(pcm).catch(() => null) : Promise.resolve(null)
  const [fallback, essentia] = await Promise.all([fallbackPromise, essentiaPromise])

  if (essentia && !ticksAreDegenerate(essentia.ticks)) {
    // Ticks are the ground truth for cutting; the reported bpm is octave-folded only as a
    // human-facing descriptor and does not thin the beats.
    const bpm = octaveNormalize(essentia.bpm)
    const agrees =
      fallback !== null &&
      Math.abs(bpm - octaveNormalize(fallback.tempo)) / bpm < AGREEMENT_TOL
    return {
      bpm,
      beats: essentia.ticks,
      downbeatPhase: findDownbeatPhase(pcm, AUDIO_SAMPLE_RATE, essentia.ticks),
      confidence: essentiaConfidence(essentia.ticks, agrees),
      source: 'essentia',
    }
  }

  if (!fallback) {
    throw new Error('beat analysis failed: neither essentia nor the fallback found a tempo')
  }

  const beats = buildGrid(fallback.offset, fallback.tempo, duration)
  return {
    bpm: octaveNormalize(fallback.tempo),
    beats,
    downbeatPhase: findDownbeatPhase(pcm, AUDIO_SAMPLE_RATE, beats),
    confidence: GRID_CONFIDENCE,
    source: 'grid',
  }
}
