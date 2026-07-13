// Pure frame/timeline math. No mediabunny or worker imports so vitest can load it in node.
import type { CutPlan } from '../types'

// Total encoded frames for a clip of `duration` seconds at `fps`.
// ceil so the final partial frame is still emitted; a 2.01s clip at 30fps yields 61 frames.
export function totalFrames(duration: number, fps: number): number {
  return Math.ceil(duration * fps)
}

// Presentation timestamp (seconds) of frame i.
export function frameTimestamp(i: number, fps: number): number {
  return i / fps
}

// Frame indices that begin a segment, so the encoder can emit a keyframe there for
// clean seeking at each cut. The first frame of segment k is the smallest i with
// i/fps >= start_k, i.e. ceil(start_k * fps). A tiny epsilon absorbs float drift on
// exact-integer boundaries so a cut at a whole frame is not pushed one frame late.
export function segmentStartFrames(plan: CutPlan, fps: number): Set<number> {
  const frames = new Set<number>()
  for (const segment of plan.segments) {
    frames.add(Math.ceil(segment.start * fps - 1e-6))
  }
  frames.add(0)
  return frames
}
