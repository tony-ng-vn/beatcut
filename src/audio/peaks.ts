// Max-abs amplitude per bucket for the waveform UI, normalized to [0,1] against the
// track's own peak so quiet songs still fill the display.
export function computePeaks(audio: AudioBuffer, buckets: number): number[] {
  if (buckets <= 0) return []
  const channels: Float32Array[] = []
  for (let c = 0; c < audio.numberOfChannels; c++) channels.push(audio.getChannelData(c))
  const length = audio.length
  const per = length / buckets

  const peaks = new Array<number>(buckets).fill(0)
  let globalMax = 0
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * per)
    const end = Math.min(length, Math.floor((b + 1) * per))
    let max = 0
    for (let i = start; i < end; i++) {
      for (let c = 0; c < channels.length; c++) {
        const v = Math.abs(channels[c][i])
        if (v > max) max = v
      }
    }
    peaks[b] = max
    if (max > globalMax) globalMax = max
  }

  if (globalMax > 0) {
    for (let b = 0; b < buckets; b++) peaks[b] = Math.min(1, peaks[b] / globalMax)
  }
  return peaks
}
