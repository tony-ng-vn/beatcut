import type { CutPlan, PhotoAsset } from '../types'

export interface ExportVideoOpts {
  plan: CutPlan
  photos: PhotoAsset[]
  audio: AudioBuffer
  trimStart: number
  trimEnd: number
  onProgress: (fraction: number) => void
}

export async function exportVideo(opts: ExportVideoOpts): Promise<Blob> {
  void opts
  throw new Error('not implemented')
}
