import type { CutPlan, PhotoAsset } from '../types'

// deterministic: same (plan, photos, time) always draws the same pixels at OUT_WIDTH x OUT_HEIGHT
export function renderFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  plan: CutPlan,
  photos: PhotoAsset[],
  time: number,
): void {
  void ctx
  void plan
  void photos
  void time
  throw new Error('not implemented')
}
