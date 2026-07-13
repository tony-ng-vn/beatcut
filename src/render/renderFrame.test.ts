import { describe, it, expect } from 'vitest'
import { computeDrawRect, punchAt } from './renderFrame'
import { OUT_WIDTH, OUT_HEIGHT, PUNCH_DURATION_S } from '../constants'

const CANVAS_ASPECT = OUT_WIDTH / OUT_HEIGHT

// portrait, landscape, square sources plus a couple of extreme aspect ratios
const PHOTOS: Array<[string, number, number]> = [
  ['portrait', 1200, 1600],
  ['landscape', 4000, 3000],
  ['square', 2000, 2000],
  ['ultrawide', 3840, 1080],
  ['skinny', 900, 4000],
]

function covers(rect: { sx: number; sy: number; sw: number; sh: number }, w: number, h: number): boolean {
  return (
    rect.sx >= -1e-6 &&
    rect.sy >= -1e-6 &&
    rect.sx + rect.sw <= w + 1e-6 &&
    rect.sy + rect.sh <= h + 1e-6 &&
    rect.sw > 0 &&
    rect.sh > 0
  )
}

describe('computeDrawRect cover-crop', () => {
  it('keeps the source rect at canvas aspect for every scale (no stretch)', () => {
    for (const [, w, h] of PHOTOS) {
      for (const scale of [1, 1.15, 1.8, 3, 10]) {
        const rect = computeDrawRect(w, h, scale, 0, 0)
        expect(rect.sw / rect.sh).toBeCloseTo(CANVAS_ASPECT, 6)
      }
    }
  })

  it('fills the limiting dimension of the photo at scale 1', () => {
    for (const [, w, h] of PHOTOS) {
      const rect = computeDrawRect(w, h, 1, 0, 0)
      const photoAspect = w / h
      if (photoAspect >= CANVAS_ASPECT) {
        // wider than canvas -> full height is used
        expect(rect.sh).toBeCloseTo(h, 6)
      } else {
        expect(rect.sw).toBeCloseTo(w, 6)
      }
    }
  })
})

describe('computeDrawRect never exposes background', () => {
  it('stays inside the photo at extreme pan and scale values', () => {
    for (const [name, w, h] of PHOTOS) {
      for (const scale of [0.01, 0.5, 1, 4, 100]) {
        for (const panX of [-2, -1, 0, 1, 2]) {
          for (const panY of [-2, 0, 2]) {
            const rect = computeDrawRect(w, h, scale, panX, panY)
            expect(covers(rect, w, h), `${name} scale=${scale} pan=${panX},${panY}`).toBe(true)
          }
        }
      }
    }
  })

  it('treats sub-unit scale as a full cover crop (clamped floor)', () => {
    const [, w, h] = PHOTOS[0]
    expect(computeDrawRect(w, h, 0.2, 0, 0)).toEqual(computeDrawRect(w, h, 1, 0, 0))
  })
})

describe('punchAt', () => {
  it('starts at punchScale at the cut', () => {
    expect(punchAt(1.4, 0)).toBeCloseTo(1.4, 6)
  })

  it('decays to exactly 1 at PUNCH_DURATION_S and stays there', () => {
    expect(punchAt(1.4, PUNCH_DURATION_S)).toBe(1)
    expect(punchAt(1.4, PUNCH_DURATION_S * 2)).toBe(1)
    expect(punchAt(2, PUNCH_DURATION_S + 5)).toBe(1)
  })

  it('is monotonically decreasing across the decay window', () => {
    let prev = Infinity
    for (let e = 0; e <= PUNCH_DURATION_S; e += PUNCH_DURATION_S / 8) {
      const v = punchAt(1.5, e)
      expect(v).toBeLessThanOrEqual(prev)
      prev = v
    }
  })
})
