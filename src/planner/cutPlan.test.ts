import { describe, it, expect } from 'vitest'
import { buildCutPlan } from './cutPlan'
import { CUT_EARLY_S } from '../constants'
import type { BeatAnalysis, CutPlanInput, CutSpeed } from '../types'

// Evenly spaced beats over [0, lastBeat]. Index i sits at i * interval.
function makeBeats(interval: number, count: number, downbeatPhase = 0): BeatAnalysis {
  const beats: number[] = []
  for (let i = 0; i < count; i++) beats.push(i * interval)
  return {
    bpm: 60 / interval,
    beats,
    downbeatPhase,
    confidence: 1,
    source: 'grid',
  }
}

function baseInput(overrides: Partial<CutPlanInput> & { beats: BeatAnalysis }): CutPlanInput {
  return {
    photoCount: 4,
    cutSpeed: 'hype',
    trimStart: 0,
    trimEnd: 8,
    seed: 42,
    ...overrides,
  }
}

const MIN_SEG = 0.25

// Local (output-timeline) times of beats whose original index matches the phase filter.
function selectedLocalTimes(
  beats: BeatAnalysis,
  cutSpeed: CutSpeed,
  trimStart: number,
  trimEnd: number,
): number[] {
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

function assertWellFormed(plan: ReturnType<typeof buildCutPlan>, duration: number) {
  expect(plan.segments.length).toBeGreaterThan(0)
  expect(plan.duration).toBe(duration)
  expect(plan.segments[0].start).toBe(0)
  expect(plan.segments[plan.segments.length - 1].end).toBe(duration)
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i]
    expect(seg.end).toBeGreaterThan(seg.start)
    if (i > 0) expect(seg.start).toBe(plan.segments[i - 1].end) // exact contiguity
    expect(seg.end - seg.start).toBeGreaterThanOrEqual(MIN_SEG - 1e-9)
  }
}

describe('buildCutPlan cadence mapping', () => {
  it('hype cuts denser than normal, normal denser than chill', () => {
    const beats = makeBeats(0.5, 17) // 0..8s, beat every 0.5s
    const hype = buildCutPlan(baseInput({ beats, cutSpeed: 'hype' }))
    const normal = buildCutPlan(baseInput({ beats, cutSpeed: 'normal' }))
    const chill = buildCutPlan(baseInput({ beats, cutSpeed: 'chill' }))
    expect(hype.segments.length).toBeGreaterThan(normal.segments.length)
    expect(normal.segments.length).toBeGreaterThan(chill.segments.length)
  })

  it('chill aligns every interior cut to a downbeat', () => {
    const beats = makeBeats(0.5, 17, 1) // downbeats at index 1,5,9,13 -> 0.5,2.5,4.5,6.5
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'chill' }))
    const downbeats = new Set(selectedLocalTimes(beats, 'chill', 0, 8))
    for (let i = 1; i < plan.segments.length; i++) {
      const beatTime = plan.segments[i].start + CUT_EARLY_S
      const hit = [...downbeats].some((d) => Math.abs(d - beatTime) < 1e-6)
      expect(hit).toBe(true)
    }
  })

  it('surfaces the first downbeat as a cut when it is not at local 0', () => {
    // downbeatPhase=2 -> downbeats at index 2,6,10,14 -> local 1.0,3.0,5.0,7.0.
    // The first downbeat at 1.0 must become its own cut, not be swallowed into a
    // double-length opening segment.
    const beats = makeBeats(0.5, 17, 2)
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'chill', trimStart: 0, trimEnd: 8 }))
    assertWellFormed(plan, 8)
    expect(plan.segments[0].end).toBeCloseTo(1.0 - CUT_EARLY_S, 6)
    // opening segment is under a full bar (2s), not a swallowed two-bar span
    expect(plan.segments[0].end - plan.segments[0].start).toBeLessThan(2)
    const downbeats = new Set(selectedLocalTimes(beats, 'chill', 0, 8))
    for (let i = 1; i < plan.segments.length; i++) {
      const beatTime = plan.segments[i].start + CUT_EARLY_S
      expect([...downbeats].some((d) => Math.abs(d - beatTime) < 1e-6)).toBe(true)
    }
  })

  it('normal aligns interior cuts to downbeats or beat 3', () => {
    const beats = makeBeats(0.5, 17, 0)
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'normal' }))
    const wanted = new Set(selectedLocalTimes(beats, 'normal', 0, 8))
    for (let i = 1; i < plan.segments.length; i++) {
      const beatTime = plan.segments[i].start + CUT_EARLY_S
      const hit = [...wanted].some((d) => Math.abs(d - beatTime) < 1e-6)
      expect(hit).toBe(true)
    }
  })

  it('hype aligns interior cuts to individual beats', () => {
    const beats = makeBeats(0.5, 17, 0)
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'hype' }))
    const wanted = new Set(selectedLocalTimes(beats, 'hype', 0, 8))
    for (let i = 1; i < plan.segments.length; i++) {
      const beatTime = plan.segments[i].start + CUT_EARLY_S
      const hit = [...wanted].some((d) => Math.abs(d - beatTime) < 1e-6)
      expect(hit).toBe(true)
    }
  })
})

describe('buildCutPlan structure', () => {
  it('is contiguous, starts at 0, ends at duration', () => {
    const beats = makeBeats(0.5, 17)
    const plan = buildCutPlan(baseInput({ beats }))
    assertWellFormed(plan, 8)
  })

  it('applies the early-cut offset to interior cuts', () => {
    const beats = makeBeats(0.5, 17, 0)
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'hype' }))
    const allLocal = beats.beats.filter((t) => t >= 0 && t <= 8)
    // some interior cut lands exactly a beat minus CUT_EARLY_S, never on the raw beat
    const second = plan.segments[1].start
    const nearestBeat = allLocal.reduce((a, b) =>
      Math.abs(b - (second + CUT_EARLY_S)) < Math.abs(a - (second + CUT_EARLY_S)) ? b : a,
    )
    expect(second).toBeCloseTo(nearestBeat - CUT_EARLY_S, 6)
  })

  it('respects trimStart by working on the output timeline', () => {
    const beats = makeBeats(0.5, 33) // 0..16s
    const plan = buildCutPlan(baseInput({ beats, trimStart: 4, trimEnd: 12 }))
    assertWellFormed(plan, 8)
  })

  it('enters the first segment with a hard cut and forces cuts on short segments', () => {
    const beats = makeBeats(0.5, 17) // 0.5s spacing -> hype segments are sub-0.6s
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'hype' }))
    expect(plan.segments[0].transition).toBe('cut')
    for (const seg of plan.segments) expect(seg.transition).toBe('cut')
  })

  it('mixes transitions on segments long enough to carry them', () => {
    const beats = makeBeats(1.2, 26) // 1.2s spacing, chill -> ~4.8s segments
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'normal', trimEnd: 30 }))
    const kinds = new Set(plan.segments.map((s) => s.transition))
    expect(plan.segments[0].transition).toBe('cut')
    expect(kinds.size).toBeGreaterThan(1) // not everything hard-cuts
  })
})

describe('buildCutPlan determinism', () => {
  it('produces identical plans for equal seeds', () => {
    const beats = makeBeats(0.5, 17)
    const a = buildCutPlan(baseInput({ beats, seed: 7 }))
    const b = buildCutPlan(baseInput({ beats, seed: 7 }))
    expect(a).toEqual(b)
  })

  it('produces different ken burns for different seeds', () => {
    const beats = makeBeats(0.5, 17)
    const a = buildCutPlan(baseInput({ beats, seed: 1 }))
    const b = buildCutPlan(baseInput({ beats, seed: 2 }))
    expect(a.segments[0].kenBurns).not.toEqual(b.segments[0].kenBurns)
  })
})

describe('buildCutPlan photo looping', () => {
  it('cycles photos in order and varies ken burns across repeats', () => {
    const beats = makeBeats(0.5, 17)
    const plan = buildCutPlan(baseInput({ beats, photoCount: 2, cutSpeed: 'hype' }))
    expect(plan.segments.length).toBeGreaterThanOrEqual(4)
    for (let i = 0; i < plan.segments.length; i++) {
      expect(plan.segments[i].photoIndex).toBe(i % 2)
    }
    // photo 0 recurs at seg 0 and seg 2; its motion must differ across passes
    const first = plan.segments[0].kenBurns
    const repeat = plan.segments[2].kenBurns
    expect(first).not.toEqual(repeat)
  })

  it('keeps every photo centered: pans drift symmetrically through center, zooms do not pan', () => {
    const beats = makeBeats(1.2, 26)
    const plan = buildCutPlan(baseInput({ beats, trimEnd: 30 }))
    for (const seg of plan.segments) {
      const k = seg.kenBurns
      // start and end offsets mirror each other, so the average position is dead center
      expect(k.fromX).toBeCloseTo(-k.toX, 6)
      expect(k.fromY).toBeCloseTo(-k.toY, 6)
      // and the drift itself stays small
      for (const v of [k.fromX, k.fromY, k.toX, k.toY]) {
        expect(Math.abs(v)).toBeLessThanOrEqual(0.121)
      }
    }
  })

  it('keeps ken burns scale gentle and pan within range', () => {
    const beats = makeBeats(0.5, 17)
    const plan = buildCutPlan(baseInput({ beats }))
    for (const seg of plan.segments) {
      const k = seg.kenBurns
      for (const s of [k.fromScale, k.toScale]) {
        expect(s).toBeGreaterThanOrEqual(1)
        expect(s).toBeLessThanOrEqual(1.08)
      }
      for (const p of [k.fromX, k.fromY, k.toX, k.toY]) {
        expect(p).toBeGreaterThanOrEqual(-1)
        expect(p).toBeLessThanOrEqual(1)
      }
    }
  })
})

describe('buildCutPlan edge cases', () => {
  it('falls back to a 2s grid when no beats fall in the trim window', () => {
    const beats = makeBeats(0.5, 5, 0) // beats at 0..2s only
    const plan = buildCutPlan(baseInput({ beats, trimStart: 10, trimEnd: 20 }))
    assertWellFormed(plan, 10)
    // grid interiors sit at 2,4,6,8
    for (let i = 1; i < plan.segments.length; i++) {
      expect(plan.segments[i].start % 2).toBeCloseTo(0, 6)
    }
  })

  it('falls back to a 2s grid for an empty beats array', () => {
    const beats: BeatAnalysis = { bpm: 0, beats: [], downbeatPhase: 0, confidence: 0, source: 'grid' }
    const plan = buildCutPlan(baseInput({ beats, trimStart: 0, trimEnd: 7 }))
    assertWellFormed(plan, 7)
  })

  it('handles photoCount of 1 (all segments show photo 0)', () => {
    const beats = makeBeats(0.5, 17)
    const plan = buildCutPlan(baseInput({ beats, photoCount: 1 }))
    for (const seg of plan.segments) expect(seg.photoIndex).toBe(0)
    // consecutive passes of the sole photo still differ
    expect(plan.segments[0].kenBurns).not.toEqual(plan.segments[1].kenBurns)
  })

  it('handles a trim window shorter than one bar', () => {
    const beats = makeBeats(0.5, 33) // beat every 0.5s, bar = 2s
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'chill', trimStart: 0, trimEnd: 1.5 }))
    assertWellFormed(plan, 1.5)
  })

  it('merges cuts so no segment is shorter than 0.25s at high BPM (hype)', () => {
    const beats = makeBeats(0.2, 21, 0) // 300 bpm, beat every 0.2s, 0..4s
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'hype', trimStart: 0, trimEnd: 4 }))
    assertWellFormed(plan, 4)
    for (const seg of plan.segments) {
      expect(seg.end - seg.start).toBeGreaterThanOrEqual(MIN_SEG - 1e-9)
    }
    // cuts still land on beats (a subset), not on an arbitrary grid
    const allLocal = beats.beats.filter((t) => t >= 0 && t <= 4)
    for (let i = 1; i < plan.segments.length; i++) {
      const beatTime = plan.segments[i].start + CUT_EARLY_S
      const hit = allLocal.some((d) => Math.abs(d - beatTime) < 1e-6)
      expect(hit).toBe(true)
    }
  })

  it('stretches the last segment to duration when beats are sparse near trimEnd', () => {
    // beats only in the first half; nothing after 5s but window runs to 8s
    const beats = makeBeats(0.5, 11, 0) // beats 0..5s
    const plan = buildCutPlan(baseInput({ beats, cutSpeed: 'hype', trimStart: 0, trimEnd: 8 }))
    assertWellFormed(plan, 8)
    const last = plan.segments[plan.segments.length - 1]
    expect(last.end).toBe(8)
    expect(last.end - last.start).toBeGreaterThan(2) // it visibly stretches
  })
})
