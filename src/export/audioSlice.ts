// Pure audio math. No mediabunny or worker imports so vitest can load it in node.

// Slice each channel to the sample range covering [start, end) seconds.
// Ranges are clamped into [0, length]: a negative start, an end past the track,
// or end < start all resolve to a valid (possibly empty) window with matching
// per-channel sample counts. Boundaries round to the nearest sample so a trim at
// t seconds lands on round(t * sampleRate).
export function sliceChannelData(
  channelData: Float32Array[],
  sampleRate: number,
  start: number,
  end: number,
): Float32Array[] {
  if (channelData.length === 0) return []

  const length = channelData[0].length
  const startSample = clamp(Math.round(start * sampleRate), 0, length)
  const endSample = clamp(Math.round(end * sampleRate), startSample, length)

  // slice() always returns a fresh Float32Array (fresh underlying buffer), so the
  // results are safe to transfer to a worker without aliasing the source AudioBuffer.
  return channelData.map((channel) => channel.slice(startSample, endSample))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}
