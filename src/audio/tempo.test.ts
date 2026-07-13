import { describe, expect, it } from 'vitest'
import {
  BPM_MAX,
  BPM_MIN,
  buildGrid,
  essentiaConfidence,
  octaveNormalize,
  ticksAreDegenerate,
} from './tempo'

describe('octaveNormalize', () => {
  it('folds fast and slow tempos into the danceable window', () => {
    expect(octaveNormalize(200)).toBeCloseTo(100)
    expect(octaveNormalize(60)).toBeCloseTo(120)
    expect(octaveNormalize(35)).toBeCloseTo(70)
  })

  it('leaves an in-range tempo untouched', () => {
    const b = octaveNormalize(128)
    expect(b).toBe(128)
    expect(b).toBeGreaterThanOrEqual(BPM_MIN)
    expect(b).toBeLessThan(BPM_MAX)
  })

  it('passes through non-positive values unchanged', () => {
    expect(octaveNormalize(0)).toBe(0)
  })
})

describe('ticksAreDegenerate', () => {
  it('rejects fewer than 8 ticks', () => {
    expect(ticksAreDegenerate([0, 0.5, 1, 1.5])).toBe(true)
  })

  it('accepts a steady grid', () => {
    const ticks = Array.from({ length: 20 }, (_, k) => k * 0.5)
    expect(ticksAreDegenerate(ticks)).toBe(false)
  })

  it('rejects intervals that wobble beyond ~8%', () => {
    // Alternating 0.5 / 0.65 intervals: ~30% swing, well past tolerance.
    const ticks: number[] = [0]
    for (let k = 0; k < 20; k++) ticks.push(ticks[ticks.length - 1] + (k % 2 ? 0.65 : 0.5))
    expect(ticksAreDegenerate(ticks)).toBe(true)
  })
})

describe('buildGrid', () => {
  it('spans the duration at the tempo interval', () => {
    const beats = buildGrid(0, 120, 4)
    expect(beats).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4])
  })

  it('walks a large offset back into the first interval', () => {
    const beats = buildGrid(0.5, 120, 2)
    expect(beats[0]).toBeCloseTo(0)
  })

  it('uses the unrounded tempo for spacing', () => {
    const beats = buildGrid(0, 123.4, 60)
    expect(beats[1] - beats[0]).toBeCloseTo(60 / 123.4)
  })

  it('returns empty for a non-positive duration', () => {
    expect(buildGrid(0, 120, 0)).toEqual([])
  })
})

describe('essentiaConfidence', () => {
  it('scores a steady lock high and boosts on cross-check agreement', () => {
    const steady = Array.from({ length: 20 }, (_, k) => k * 0.5)
    const withAgree = essentiaConfidence(steady, true)
    const withoutAgree = essentiaConfidence(steady, false)
    expect(withAgree).toBeGreaterThan(withoutAgree)
    expect(withAgree).toBeGreaterThan(0.8)
    expect(withAgree).toBeLessThanOrEqual(0.95)
  })

  it('scores an irregular lock lower and never below the floor', () => {
    const jittery: number[] = [0]
    for (let k = 0; k < 20; k++) jittery.push(jittery[jittery.length - 1] + (k % 2 ? 0.7 : 0.4))
    const c = essentiaConfidence(jittery, false)
    expect(c).toBeGreaterThanOrEqual(0.4)
    expect(c).toBeLessThan(0.8)
  })
})
