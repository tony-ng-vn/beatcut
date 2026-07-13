// Pure downbeat-phase heuristic. No client-side lib does downbeats, so we assume 4/4
// and pick the beat phase (0..3) carrying the most low-frequency energy -- kick drums
// land on the bar's downbeat. Kept pure over (pcm, sampleRate, ticks) so it is unit
// testable in node with synthetic clicks.

// Kicks live below ~150Hz; a one-pole lowpass is enough to isolate them from snares/hats.
const LOWPASS_HZ = 150
// RMS window around each beat, +/- 25ms. Wide enough to catch a kick transient, narrow
// enough not to bleed into the next beat.
const WINDOW_S = 0.025

function lowpass(pcm: Float32Array, sampleRate: number): Float32Array {
  const dt = 1 / sampleRate
  const rc = 1 / (2 * Math.PI * LOWPASS_HZ)
  const alpha = dt / (rc + dt)
  const out = new Float32Array(pcm.length)
  let prev = 0
  for (let i = 0; i < pcm.length; i++) {
    prev = prev + alpha * (pcm[i] - prev)
    out[i] = prev
  }
  return out
}

function windowRms(signal: Float32Array, center: number, half: number): number {
  const start = Math.max(0, center - half)
  const end = Math.min(signal.length, center + half)
  if (end <= start) return 0
  let sum = 0
  for (let i = start; i < end; i++) sum += signal[i] * signal[i]
  return Math.sqrt(sum / (end - start))
}

export function findDownbeatPhase(pcm: Float32Array, sampleRate: number, ticks: number[]): number {
  // Need at least two full bars to compare phases meaningfully.
  if (ticks.length < 8) return 0

  const low = lowpass(pcm, sampleRate)
  const half = Math.max(1, Math.round(WINDOW_S * sampleRate))

  let bestPhase = 0
  let bestEnergy = -1
  for (let phase = 0; phase < 4; phase++) {
    let energy = 0
    let count = 0
    for (let k = phase; k < ticks.length; k += 4) {
      energy += windowRms(low, Math.round(ticks[k] * sampleRate), half)
      count++
    }
    // Compare the mean per beat, not the raw sum. When tick count is not a multiple
    // of 4, the low phases carry one extra beat; summing would bias toward them.
    const mean = count > 0 ? energy / count : 0
    if (mean > bestEnergy) {
      bestEnergy = mean
      bestPhase = phase
    }
  }
  return bestPhase
}
