import { OUT_WIDTH, OUT_HEIGHT, TRANSITION_S } from '../constants'
import type { CutPlan, PhotoAsset, Segment } from '../types'

// Source rectangle in photo pixels that, drawn onto the full canvas, cover-crops
// the photo to the canvas aspect. scale >= 1 zooms in; pan shifts within the slack.
export interface DrawRect {
  sx: number
  sy: number
  sw: number
  sh: number
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
}

// Pure geometry, unit-tested. Clamping scale to >= 1 and pan to [-1, 1] guarantees the
// source rect stays inside the photo, so the drawn image always fully covers the canvas.
export function computeDrawRect(
  photoW: number,
  photoH: number,
  scale: number,
  panX: number,
  panY: number,
): DrawRect {
  const canvasAspect = OUT_WIDTH / OUT_HEIGHT
  const s = Math.max(1, scale)
  const photoAspect = photoW / photoH

  let baseCropW: number
  let baseCropH: number
  if (photoAspect >= canvasAspect) {
    // photo is wider than the canvas aspect -> full height, crop the sides
    baseCropH = photoH
    baseCropW = photoH * canvasAspect
  } else {
    baseCropW = photoW
    baseCropH = photoW / canvasAspect
  }

  const sw = baseCropW / s
  const sh = baseCropH / s
  const slackX = photoW - sw
  const slackY = photoH - sh
  const sx = (slackX * (clamp(panX, -1, 1) + 1)) / 2
  const sy = (slackY * (clamp(panY, -1, 1) + 1)) / 2
  return { sx, sy, sw, sh }
}

// Transition window for a segment: capped so neither the incoming nor the
// outgoing clip loses more than 40 percent of its screen time to the blend.
export function transitionWindow(span: number, prevSpan: number): number {
  return Math.min(TRANSITION_S, span * 0.4, prevSpan * 0.4)
}

// Eased progress through the transition at `elapsed` seconds into the segment;
// 1 means the transition is over (or there is none).
export function transitionProgress(span: number, prevSpan: number, elapsed: number): number {
  const window = transitionWindow(span, prevSpan)
  if (window <= 0 || elapsed >= window) return 1
  return easeInOutQuad(clamp(elapsed / window, 0, 1))
}

function findSegmentIndex(segments: Segment[], time: number): number {
  let lo = 0
  let hi = segments.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (segments[mid].start <= time) lo = mid
    else hi = mid - 1
  }
  return lo
}

// Draws one segment's photo at its ken burns state for `time`, with optional
// horizontal destination offset (slides) and alpha (fades).
function drawSegment(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  seg: Segment,
  photos: PhotoAsset[],
  time: number,
  alpha: number,
  dx: number,
): void {
  const photo = photos[seg.photoIndex]
  if (!photo || alpha <= 0) return
  const span = seg.end - seg.start
  const eased = easeInOutQuad(span > 0 ? clamp((time - seg.start) / span, 0, 1) : 0)
  const scale = lerp(seg.kenBurns.fromScale, seg.kenBurns.toScale, eased)
  const panX = lerp(seg.kenBurns.fromX, seg.kenBurns.toX, eased)
  const panY = lerp(seg.kenBurns.fromY, seg.kenBurns.toY, eased)
  const { sx, sy, sw, sh } = computeDrawRect(photo.width, photo.height, scale, panX, panY)
  ctx.globalAlpha = clamp(alpha, 0, 1)
  ctx.drawImage(photo.bitmap, sx, sy, sw, sh, dx, 0, OUT_WIDTH, OUT_HEIGHT)
  ctx.globalAlpha = 1
}

// deterministic: same (plan, photos, time) always draws the same pixels at OUT_WIDTH x OUT_HEIGHT
export function renderFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  plan: CutPlan,
  photos: PhotoAsset[],
  time: number,
): void {
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT)
  if (plan.segments.length === 0 || photos.length === 0) return

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  const t = clamp(time, 0, plan.duration)
  const idx = findSegmentIndex(plan.segments, t)
  const seg = plan.segments[idx]
  const prev = idx > 0 ? plan.segments[idx - 1] : null

  const p = prev && seg.transition !== 'cut'
    ? transitionProgress(seg.end - seg.start, prev.end - prev.start, t - seg.start)
    : 1

  if (p >= 1 || !prev) {
    drawSegment(ctx, seg, photos, t, 1, 0)
    return
  }

  // The outgoing clip holds its final frame under the incoming one.
  switch (seg.transition) {
    case 'fade':
      drawSegment(ctx, prev, photos, prev.end, 1, 0)
      drawSegment(ctx, seg, photos, t, p, 0)
      break
    case 'slide-left':
      drawSegment(ctx, prev, photos, prev.end, 1, -OUT_WIDTH * p)
      drawSegment(ctx, seg, photos, t, 1, OUT_WIDTH * (1 - p))
      break
    case 'slide-right':
      drawSegment(ctx, prev, photos, prev.end, 1, OUT_WIDTH * p)
      drawSegment(ctx, seg, photos, t, 1, -OUT_WIDTH * (1 - p))
      break
  }
}
