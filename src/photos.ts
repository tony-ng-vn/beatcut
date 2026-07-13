import type { PhotoAsset } from './types'

// Cap decoded photos to ~2x output long edge so a big drop does not exhaust memory.
const MAX_LONG_EDGE = 2160

// A photo carries its decoded bitmap (for render/export) plus an object URL for the
// thumbnail strip. The URL and the bitmap must be released together; use disposePhoto.
export interface PhotoItem extends PhotoAsset {
  url: string
}

let photoSeq = 0

export async function decodePhoto(file: File): Promise<PhotoItem> {
  const probe = await createImageBitmap(file)
  const long = Math.max(probe.width, probe.height)
  let bitmap = probe
  if (long > MAX_LONG_EDGE) {
    const scale = MAX_LONG_EDGE / long
    // Resize from the decoded probe, not the File: decoding a large JPEG twice
    // doubles both the CPU cost and the transient full-resolution allocation.
    bitmap = await createImageBitmap(probe, {
      resizeWidth: Math.round(probe.width * scale),
      resizeHeight: Math.round(probe.height * scale),
      resizeQuality: 'high',
    })
    probe.close()
  }
  return {
    id: `photo-${photoSeq++}`,
    bitmap,
    width: bitmap.width,
    height: bitmap.height,
    url: URL.createObjectURL(file),
  }
}

export function disposePhoto(photo: PhotoItem): void {
  URL.revokeObjectURL(photo.url)
  photo.bitmap.close()
}
