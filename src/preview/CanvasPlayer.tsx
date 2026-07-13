import type { CutPlan, PhotoAsset } from '../types'

export interface CanvasPlayerProps {
  plan: CutPlan
  photos: PhotoAsset[]
  audioUrl: string
  trimStart: number
  trimEnd: number
}

// placeholder until the preview module lands; keeps App.tsx and other consumers compiling
export function CanvasPlayer(props: CanvasPlayerProps) {
  void props
  return <div>CanvasPlayer placeholder</div>
}
