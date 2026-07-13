export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  void file
  throw new Error('not implemented')
}

// buckets -> 0..1 amplitude per bucket, for waveform UI
export function computePeaks(audio: AudioBuffer, buckets: number): number[] {
  void audio
  void buckets
  throw new Error('not implemented')
}
