import { describe, it, expect } from 'vitest'
import { sliceChannelData } from './audioSlice'

// sampleRate 100 keeps the seconds->sample math easy to read: 1 sample == 0.01s.
function ramp(length: number, base = 0): Float32Array {
  const a = new Float32Array(length)
  for (let i = 0; i < length; i++) a[i] = base + i
  return a
}

describe('sliceChannelData', () => {
  it('returns exact sample counts for an in-range window', () => {
    const data = [ramp(100), ramp(100, 1000)]
    const out = sliceChannelData(data, 100, 0.1, 0.5)
    expect(out).toHaveLength(2)
    expect(out[0]).toHaveLength(40)
    expect(out[1]).toHaveLength(40)
    expect(out[0][0]).toBe(10)
    expect(out[0][39]).toBe(49)
    expect(out[1][0]).toBe(1010)
  })

  it('rounds boundaries to the nearest sample', () => {
    const data = [ramp(100)]
    // 0.104*100 = 10.4 -> 10 ; 0.156*100 = 15.6 -> 16
    const out = sliceChannelData(data, 100, 0.104, 0.156)
    expect(out[0]).toHaveLength(6)
    expect(out[0][0]).toBe(10)
    expect(out[0][5]).toBe(15)
  })

  it('clamps a negative start to 0', () => {
    const data = [ramp(50)]
    const out = sliceChannelData(data, 100, -0.2, 0.1)
    expect(out[0]).toHaveLength(10)
    expect(out[0][0]).toBe(0)
  })

  it('clamps an end past the track to the track length', () => {
    const data = [ramp(50)]
    const out = sliceChannelData(data, 100, 0.4, 5)
    expect(out[0]).toHaveLength(10)
    expect(out[0][9]).toBe(49)
  })

  it('yields an empty window when end precedes start', () => {
    const data = [ramp(50)]
    const out = sliceChannelData(data, 100, 0.3, 0.1)
    expect(out[0]).toHaveLength(0)
  })

  it('returns fresh buffers that do not alias the source', () => {
    const data = [ramp(10)]
    const out = sliceChannelData(data, 100, 0, 0.1)
    out[0][0] = 999
    expect(data[0][0]).toBe(0)
  })

  it('returns an empty array for no channels', () => {
    expect(sliceChannelData([], 100, 0, 1)).toEqual([])
  })
})
