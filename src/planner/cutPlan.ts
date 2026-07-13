import type { CutPlan, CutPlanInput, KenBurns, Segment } from '../types'
import { CUT_EARLY_S } from '../constants'

// No segment may be shorter than this; sub-threshold cuts get merged away.
const MIN_SEGMENT_S = 0.25
// Cut cadence when there are no usable beats to lock onto.
const GRID_INTERVAL_S = 2
// Beat-punch zoom applied at every segment start (renderer decays it).
const PUNCH_SCALE = 1.06
// Ken Burns zoom sits between 1.0 and 1.0 + this.
const KB_MAX_ZOOM = 0.12
const KB_MIN_ZOOM = 0.06
// Pan travel as a fraction of the post-crop slack; stays well inside -1..1.
const KB_PAN = 0.3

function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Local (output-timeline) beat times matching the cadence's bar-phase filter.
// Phase is computed from the ORIGINAL beat index so trimming leading beats
// never shifts which beats count as downbeats.
function selectCutBeats(input: CutPlanInput): number[] {
  const { beats, cutSpeed, trimStart, trimEnd } = input
  const out: number[] = []
  for (let i = 0; i < beats.beats.length; i++) {
    const t = beats.beats[i]
    if (t < trimStart || t > trimEnd) continue
    const phase = (((i - beats.downbeatPhase) % 4) + 4) % 4
    const keep =
      cutSpeed === 'hype' ||
      (cutSpeed === 'normal' && (phase === 0 || phase === 2)) ||
      (cutSpeed === 'chill' && phase === 0)
    if (keep) out.push(t - trimStart)
  }
  return out
}

function allWindowBeats(input: CutPlanInput): number[] {
  const { beats, trimStart, trimEnd } = input
  return beats.beats.filter((t) => t >= trimStart && t <= trimEnd).map((t) => t - trimStart)
}

// Turn cut beats into contiguous boundaries [0, ..., duration]. Segment 0 always
// starts at 0; a first cut sitting at local 0 folds into that start, but a first
// cut later in the window (downbeatPhase > 0, or trimStart between beats) becomes
// a real boundary so its downbeat is not swallowed. Interior cuts carry the
// early-beat offset. The min-segment gate keeps boundaries strictly ascending
// and drops slivers against both 0 and duration.
function boundariesFromCuts(cutBeats: number[], duration: number): number[] {
  const boundaries = [0]
  let prev = 0
  for (let k = 0; k < cutBeats.length; k++) {
    const c = cutBeats[k] - CUT_EARLY_S
    if (c - prev >= MIN_SEGMENT_S && duration - c >= MIN_SEGMENT_S) {
      boundaries.push(c)
      prev = c
    }
  }
  boundaries.push(duration)
  return boundaries
}

function gridBoundaries(duration: number): number[] {
  const boundaries = [0]
  let prev = 0
  for (let t = GRID_INTERVAL_S; t < duration; t += GRID_INTERVAL_S) {
    if (t - prev >= MIN_SEGMENT_S && duration - t >= MIN_SEGMENT_S) {
      boundaries.push(t)
      prev = t
    }
  }
  boundaries.push(duration)
  return boundaries
}

function makeKenBurns(rng: () => number, pass: number): KenBurns {
  const zoom = KB_MIN_ZOOM + rng() * (KB_MAX_ZOOM - KB_MIN_ZOOM)
  // Alternate zoom direction by pass so a repeated photo never loops identically.
  const zoomIn = pass % 2 === 0
  const fromScale = zoomIn ? 1 : 1 + zoom
  const toScale = zoomIn ? 1 + zoom : 1
  const a1 = rng() * Math.PI * 2
  const a2 = rng() * Math.PI * 2
  return {
    fromScale,
    toScale,
    fromX: Math.cos(a1) * KB_PAN,
    fromY: Math.sin(a1) * KB_PAN,
    toX: Math.cos(a2) * KB_PAN,
    toY: Math.sin(a2) * KB_PAN,
  }
}

export function buildCutPlan(input: CutPlanInput): CutPlan {
  const duration = input.trimEnd - input.trimStart
  const photoCount = Math.max(1, input.photoCount)

  let cutBeats = selectCutBeats(input)
  if (cutBeats.length === 0) cutBeats = allWindowBeats(input)

  const boundaries =
    cutBeats.length === 0 ? gridBoundaries(duration) : boundariesFromCuts(cutBeats, duration)

  const segments: Segment[] = []
  for (let i = 0; i < boundaries.length - 1; i++) {
    const rng = mulberry32(input.seed + i)
    const pass = Math.floor(i / photoCount)
    segments.push({
      photoIndex: i % photoCount,
      start: boundaries[i],
      end: boundaries[i + 1],
      kenBurns: makeKenBurns(rng, pass),
      punchScale: PUNCH_SCALE,
    })
  }

  return { segments, duration }
}
