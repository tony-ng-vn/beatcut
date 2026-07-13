import { describe, it, expect } from 'vitest'
import type { CutPlan, Segment } from '../types'
import { totalFrames, frameTimestamp, segmentStartFrames } from './frameMath'

function seg(start: number, end: number): Segment {
  return {
    photoIndex: 0,
    start,
    end,
    kenBurns: { fromScale: 1, toScale: 1, fromX: 0, fromY: 0, toX: 0, toY: 0 },
    transition: 'cut' as const,
  }
}

describe('totalFrames', () => {
  it('emits the final partial frame via ceil', () => {
    expect(totalFrames(2, 30)).toBe(60)
    expect(totalFrames(2.01, 30)).toBe(61)
  })

  it('is 0 for a zero-length clip', () => {
    expect(totalFrames(0, 30)).toBe(0)
  })
})

describe('frameTimestamp', () => {
  it('maps frame index to seconds', () => {
    expect(frameTimestamp(0, 30)).toBe(0)
    expect(frameTimestamp(30, 30)).toBe(1)
  })
})

describe('segmentStartFrames', () => {
  it('picks the first frame at or after each segment start (ceil, not round)', () => {
    const plan: CutPlan = { segments: [seg(0, 0.5), seg(0.5, 0.51), seg(0.51, 2)], duration: 2 }
    const frames = segmentStartFrames(plan, 30)
    // 0.5*30 = 15 exactly; 0.51*30 = 15.3 -> ceil rounds up to 16, not down to 15.
    expect([...frames].sort((a, b) => a - b)).toEqual([0, 15, 16])
  })

  it('does not push an exact frame boundary one frame late', () => {
    const plan: CutPlan = { segments: [seg(0, 1), seg(1, 2)], duration: 2 }
    const frames = segmentStartFrames(plan, 30)
    expect(frames.has(30)).toBe(true)
    expect(frames.has(31)).toBe(false)
  })

  it('always includes frame 0', () => {
    const plan: CutPlan = { segments: [seg(0, 1)], duration: 1 }
    expect(segmentStartFrames(plan, 30).has(0)).toBe(true)
  })
})
