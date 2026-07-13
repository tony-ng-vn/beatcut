// Pure tempo/beat helpers. No DOM or wasm dependencies so they run in node/vitest
// and cannot crash a test on import. beatEngine composes these around the browser-only
// resample + worker + guess() plumbing.

// Human-danceable tempo range. Trackers often lock onto double- or half-time; folding
// into this window gives a stable bpm number for the UI and cut-speed math.
export const BPM_MIN = 70
export const BPM_MAX = 180

// Grid fallback is a constant-tempo assumption with no real beat tracking, so its
// confidence is capped well below a good essentia lock (0.4..0.95). Kept a plain
// constant so the scale is obvious to whoever reads BeatAnalysis.confidence.
export const GRID_CONFIDENCE = 0.4

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

// Fold a bpm into [BPM_MIN, BPM_MAX) by octave (2x) steps. The window ratio (~2.57)
// exceeds 2, so this always terminates.
export function octaveNormalize(bpm: number): number {
  if (!(bpm > 0)) return bpm
  let b = bpm
  while (b < BPM_MIN) b *= 2
  while (b >= BPM_MAX) b /= 2
  return b
}

export function ticksToIntervals(ticks: number[]): number[] {
  const out: number[] = []
  for (let i = 1; i < ticks.length; i++) out.push(ticks[i] - ticks[i - 1])
  return out
}

// A tracker result we should distrust and replace with the grid fallback: too few
// beats to be meaningful, or the trimmed inter-beat intervals wobble by more than ~8%
// off their median (a steady song should be far tighter than that).
export function ticksAreDegenerate(ticks: number[]): boolean {
  if (ticks.length < 8) return true
  const intervals = ticksToIntervals(ticks).sort((a, b) => a - b)
  const lo = Math.floor(intervals.length * 0.1)
  const hi = Math.ceil(intervals.length * 0.9)
  const mid = intervals.slice(lo, hi)
  if (mid.length === 0) return true
  const median = mid[Math.floor(mid.length / 2)]
  if (median <= 0) return true
  return mid.some((v) => Math.abs(v - median) / median > 0.08)
}

// Constant-tempo grid for the fallback path. Uses the UNROUNDED tempo for the interval
// so phase does not drift over a long track; offset is treated as phase only (it was
// derived against the rounded bpm) and walked back into the first interval.
export function buildGrid(offset: number, tempo: number, duration: number): number[] {
  const interval = 60 / tempo
  if (!(interval > 0) || !(duration > 0)) return []
  let t = offset % interval
  if (t < 0) t += interval
  const beats: number[] = []
  for (; t <= duration + 1e-9; t += interval) beats.push(t)
  return beats
}

// Confidence for an essentia lock. degara reports confidence 0, so we infer quality
// from beat regularity (coefficient of variation of intervals) and nudge up when the
// web-audio-beat-detector cross-check agrees on tempo. Scale: cv ~0.05 -> ~0.8; a
// ragged cv ~0.15 -> ~0.55; clamped to [0.4, 0.95].
export function essentiaConfidence(ticks: number[], agreesWithGuess: boolean): number {
  const intervals = ticksToIntervals(ticks)
  if (intervals.length === 0) return 0.4
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length
  const variance = intervals.reduce((a, b) => a + (b - mean) ** 2, 0) / intervals.length
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 1
  const regularity = clamp(1 - cv * 4, 0, 1)
  const base = 0.4 + regularity * 0.5
  const withAgreement = agreesWithGuess ? base + 0.1 : base
  return clamp(withAgreement, 0.4, 0.95)
}
