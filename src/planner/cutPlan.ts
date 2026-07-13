import type { CutPlan, CutPlanInput, KenBurns, Segment, Transition } from '../types'
import { CUT_EARLY_S } from '../constants'

// No segment may be shorter than this; sub-threshold cuts get merged away.
const MIN_SEGMENT_S = 0.25
// Cut cadence when there are no usable beats to lock onto.
const GRID_INTERVAL_S = 2
// Segments shorter than this always hard-cut; a transition would eat the whole clip.
const MIN_TRANSITION_SEGMENT_S = 0.6
// Ken Burns zoom stays subtle; most segments do not zoom at all.
const KB_MAX_ZOOM = 0.07
const KB_MIN_ZOOM = 0.04
// Fixed gentle scale for pan-only motion, so the crop has slack to travel in.
const KB_PAN_SCALE = 1.05
// Half-travel of a pan drift. Small and symmetric around center: the subject must
// stay centered; on wide photos the crop slack is huge and larger values visibly
// shove the subject off-frame.
const KB_PAN = 0.12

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

// Most photos read as "normal": static or a gentle drift. Zooms are the seasoning,
// not the meal, and repeats of the same photo pick a different motion by pass.
function makeKenBurns(rng: () => number, pass: number): KenBurns {
  const roll = (rng() + pass * 0.37) % 1
  if (roll < 0.35) {
    // static
    return { fromScale: 1, toScale: 1, fromX: 0, fromY: 0, toX: 0, toY: 0 }
  }
  if (roll < 0.7) {
    // gentle drift THROUGH center: from -d to +d along a random direction, so the
    // subject sits centered on average and never parks in a corner
    const a = rng() * Math.PI * 2
    const dx = Math.cos(a) * KB_PAN
    const dy = Math.sin(a) * KB_PAN
    return {
      fromScale: KB_PAN_SCALE,
      toScale: KB_PAN_SCALE,
      fromX: -dx,
      fromY: -dy,
      toX: dx,
      toY: dy,
    }
  }
  // soft zoom, dead-center so the subject stays put
  const zoom = KB_MIN_ZOOM + rng() * (KB_MAX_ZOOM - KB_MIN_ZOOM)
  const zoomIn = roll < 0.85
  return {
    fromScale: zoomIn ? 1 : 1 + zoom,
    toScale: zoomIn ? 1 + zoom : 1,
    fromX: 0,
    fromY: 0,
    toX: 0,
    toY: 0,
  }
}

function pickTransition(rng: () => number, span: number, prevSpan: number): Transition {
  if (span < MIN_TRANSITION_SEGMENT_S || prevSpan < MIN_TRANSITION_SEGMENT_S) return 'cut'
  const roll = rng()
  if (roll < 0.4) return 'cut'
  if (roll < 0.7) return 'fade'
  return roll < 0.85 ? 'slide-left' : 'slide-right'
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
    const span = boundaries[i + 1] - boundaries[i]
    const prevSpan = i > 0 ? boundaries[i] - boundaries[i - 1] : 0
    segments.push({
      photoIndex: i % photoCount,
      start: boundaries[i],
      end: boundaries[i + 1],
      kenBurns: makeKenBurns(rng, pass),
      transition: i === 0 ? 'cut' : pickTransition(rng, span, prevSpan),
    })
  }

  return { segments, duration }
}
