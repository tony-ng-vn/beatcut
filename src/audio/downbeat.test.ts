import { describe, expect, it } from 'vitest'
import { findDownbeatPhase } from './downbeat'

const SR = 44100
const BURST_HZ = 80
const BURST_S = 0.05

// Additively write a low-frequency burst (kick-like) of the given amplitude at `atSample`.
function addBurst(pcm: Float32Array, atSample: number, amplitude: number): void {
  const len = Math.round(BURST_S * SR)
  for (let i = 0; i < len; i++) {
    const idx = atSample + i
    if (idx >= pcm.length) break
    // Short fade-out so the burst has a clean transient without clicks at its tail.
    const envelope = 1 - i / len
    pcm[idx] += amplitude * envelope * Math.sin((2 * Math.PI * BURST_HZ * i) / SR)
  }
}

// Build PCM with a burst on every tick; ticks whose index mod 4 === loudPhase are louder.
function synthesize(ticks: number[], loudPhase: number): Float32Array {
  const last = ticks[ticks.length - 1]
  const pcm = new Float32Array(Math.ceil((last + BURST_S + 0.1) * SR))
  ticks.forEach((t, k) => {
    const amplitude = k % 4 === loudPhase ? 1 : 0.3
    addBurst(pcm, Math.round(t * SR), amplitude)
  })
  return pcm
}

function grid(count: number, interval: number): number[] {
  return Array.from({ length: count }, (_, k) => 0.25 + k * interval)
}

describe('findDownbeatPhase', () => {
  it('finds the phase carrying the loud downbeats', () => {
    const ticks = grid(16, 0.5)
    for (const phase of [0, 1, 2, 3]) {
      expect(findDownbeatPhase(synthesize(ticks, phase), SR, ticks)).toBe(phase)
    }
  })

  it('works at a different tempo', () => {
    const ticks = grid(24, 0.35)
    expect(findDownbeatPhase(synthesize(ticks, 2), SR, ticks)).toBe(2)
  })

  it('returns 0 when there are fewer than 8 ticks', () => {
    const ticks = grid(5, 0.5)
    // Loud on phase 1, but too few ticks to trust -> default phase 0.
    expect(findDownbeatPhase(synthesize(ticks, 1), SR, ticks)).toBe(0)
  })
})
