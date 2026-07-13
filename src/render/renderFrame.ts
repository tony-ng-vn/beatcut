import { OUT_WIDTH, OUT_HEIGHT, PUNCH_DURATION_S } from '../constants'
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

// Beat punch decays linearly from punchScale at the cut to exactly 1 at PUNCH_DURATION_S.
export function punchAt(punchScale: number, elapsed: number): number {
  return 1 + (punchScale - 1) * Math.max(0, 1 - elapsed / PUNCH_DURATION_S)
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

function findSegment(segments: Segment[], time: number): Segment {
  let lo = 0
  let hi = segments.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (segments[mid].start <= time) lo = mid
    else hi = mid - 1
  }
  return segments[lo]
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

  const t = clamp(time, 0, plan.duration)
  const seg = findSegment(plan.segments, t)
  const photo = photos[seg.photoIndex]
  if (!photo) return

  const span = seg.end - seg.start
  const eased = easeInOutQuad(span > 0 ? clamp((t - seg.start) / span, 0, 1) : 0)
  const scale = lerp(seg.kenBurns.fromScale, seg.kenBurns.toScale, eased)
  const punch = punchAt(seg.punchScale, t - seg.start)
  const panX = lerp(seg.kenBurns.fromX, seg.kenBurns.toX, eased)
  const panY = lerp(seg.kenBurns.fromY, seg.kenBurns.toY, eased)

  const { sx, sy, sw, sh } = computeDrawRect(photo.width, photo.height, scale * punch, panX, panY)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo.bitmap, sx, sy, sw, sh, 0, 0, OUT_WIDTH, OUT_HEIGHT)
}
