import type { BeatAnalysis } from '../types'
import { guess } from 'web-audio-beat-detector'
import { findDownbeatPhase } from './downbeat'
import {
  GRID_CONFIDENCE,
  buildGrid,
  essentiaConfidence,
  octaveNormalize,
  ticksAreDegenerate,
} from './tempo'

// essentia rhythm algos assume 44.1k mono; we resample+downmix to this before analysis.
const TARGET_SR = 44100
// Trackers are unreliable below ~10s; short clips go straight to the grid fallback.
const MIN_TRACK_S = 10
// Bound the wasm round-trip so a stuck worker cannot hang the whole pipeline.
const WORKER_TIMEOUT_MS = 20000
// Cross-check agreement threshold: essentia vs guess within 5% counts as a match.
const AGREEMENT_TOL = 0.05

async function resampleMono(audio: AudioBuffer): Promise<Float32Array> {
  const frames = Math.ceil(audio.duration * TARGET_SR)
  const ctx = new OfflineAudioContext(1, frames, TARGET_SR)
  const src = ctx.createBufferSource()
  src.buffer = audio
  src.connect(ctx.destination)
  src.start()
  const rendered = await ctx.startRendering()
  return rendered.getChannelData(0)
}

function runEssentia(pcm: Float32Array): Promise<{ bpm: number; ticks: number[] }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => {
      worker.terminate()
      reject(new Error('essentia worker timeout'))
    }, WORKER_TIMEOUT_MS)

    worker.onmessage = (event: MessageEvent) => {
      clearTimeout(timer)
      worker.terminate()
      const data = event.data as { bpm: number; ticks: number[] } | { error: string }
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.onerror = (event: ErrorEvent) => {
      clearTimeout(timer)
      worker.terminate()
      reject(new Error(event.message || 'essentia worker error'))
    }

    // Send the worker its own copy so we keep pcm on the main thread for the downbeat
    // heuristic; transferring the copy's buffer keeps this zero-extra-retention.
    const copy = pcm.slice()
    worker.postMessage({ pcm: copy }, { transfer: [copy.buffer] })
  })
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

  const fallback = await crossCheck(audio)

  let essentia: { bpm: number; ticks: number[] } | null = null
  if (duration >= MIN_TRACK_S) {
    try {
      essentia = await runEssentia(pcm)
    } catch {
      essentia = null
    }
  }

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
      downbeatPhase: findDownbeatPhase(pcm, TARGET_SR, essentia.ticks),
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
    downbeatPhase: findDownbeatPhase(pcm, TARGET_SR, beats),
    confidence: GRID_CONFIDENCE,
    source: 'grid',
  }
}
