import { useCallback, useMemo, useRef, useState } from 'react'
import { decodeAudioFile, computePeaks } from './audio/decode'
import { analyzeBeats } from './audio/beatEngine'
import { buildCutPlan } from './planner/cutPlan'
import type { BeatAnalysis, CutPlan, CutSpeed, PhotoAsset } from './types'

// Cap decoded photos to ~2x output long edge so a big drop does not exhaust memory.
const MAX_LONG_EDGE = 2160
const WAVEFORM_BUCKETS = 400
const CUT_PLAN_SEED = 1

// A photo carries its decoded bitmap (for render/export) plus an object URL for the thumbnail strip.
export interface PhotoItem extends PhotoAsset {
  url: string
}

export interface Song {
  audio: AudioBuffer
  url: string // playback URL built from the original File, not the detached decoded buffer
  peaks: number[]
  duration: number
}

export type AnalysisState =
  | { status: 'idle' }
  | { status: 'analyzing' }
  | { status: 'ready'; beats: BeatAnalysis }
  | { status: 'error'; message: string }

export type ExportState =
  | { status: 'idle' }
  | { status: 'exporting'; progress: number }
  | { status: 'done'; url: string }
  | { status: 'error'; message: string }

let photoSeq = 0

async function decodePhoto(file: File): Promise<PhotoItem> {
  const probe = await createImageBitmap(file)
  const long = Math.max(probe.width, probe.height)
  let bitmap = probe
  if (long > MAX_LONG_EDGE) {
    const scale = MAX_LONG_EDGE / long
    bitmap = await createImageBitmap(file, {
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

export function useProjectState() {
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [song, setSong] = useState<Song | null>(null)
  const [analysis, setAnalysis] = useState<AnalysisState>({ status: 'idle' })
  const [cutSpeed, setCutSpeed] = useState<CutSpeed>('normal')
  const [trimStart, setTrimStart] = useState(0)
  const [trimEnd, setTrimEnd] = useState(0)
  const [exportState, setExportState] = useState<ExportState>({ status: 'idle' })
  // Set when a drop's images all fail to decode, so the UI can explain the silence.
  const [photoError, setPhotoError] = useState<string | null>(null)

  // Guards a stale analysis result (from a replaced song) overwriting a newer one.
  const analysisRunRef = useRef(0)

  const runAnalysis = useCallback(async (audio: AudioBuffer) => {
    const run = ++analysisRunRef.current
    setAnalysis({ status: 'analyzing' })
    try {
      const beats = await analyzeBeats(audio)
      if (analysisRunRef.current === run) setAnalysis({ status: 'ready', beats })
    } catch (err) {
      if (analysisRunRef.current === run) {
        setAnalysis({ status: 'error', message: err instanceof Error ? err.message : String(err) })
      }
    }
  }, [])

  const addFiles = useCallback(
    async (files: File[]) => {
      const images = files.filter((f) => f.type.startsWith('image/'))
      const audios = files.filter((f) => f.type.startsWith('audio/'))

      if (images.length > 0) {
        const decoded = await Promise.all(
          images.map((f) =>
            decodePhoto(f).catch(() => null), // one bad file must not sink the whole drop
          ),
        )
        const ok = decoded.filter((p): p is PhotoItem => p !== null)
        if (ok.length > 0) {
          setPhotos((prev) => [...prev, ...ok])
          setPhotoError(null)
        } else {
          setPhotoError('Could not read those images. Try JPG, PNG, or WebP files.')
        }
      }

      // The last audio file wins; replacing the song revokes the old playback URL.
      const audioFile = audios[audios.length - 1]
      if (audioFile) {
        try {
          const audio = await decodeAudioFile(audioFile)
          const url = URL.createObjectURL(audioFile)
          setSong((prev) => {
            if (prev) URL.revokeObjectURL(prev.url)
            return { audio, url, peaks: computePeaks(audio, WAVEFORM_BUCKETS), duration: audio.duration }
          })
          setTrimStart(0)
          setTrimEnd(audio.duration)
          void runAnalysis(audio)
        } catch (err) {
          setAnalysis({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    },
    [runAnalysis],
  )

  const removePhoto = useCallback((id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id)
      if (target) {
        URL.revokeObjectURL(target.url)
        target.bitmap.close()
      }
      return prev.filter((p) => p.id !== id)
    })
  }, [])

  const reorderPhotos = useCallback((from: number, to: number) => {
    setPhotos((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev
      const next = prev.slice()
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }, [])

  const setTrim = useCallback((start: number, end: number) => {
    setTrimStart(start)
    setTrimEnd(end)
  }, [])

  const beats = analysis.status === 'ready' ? analysis.beats : null

  // Replans instantly on reorder/remove/slider/trim. Never re-runs beat analysis.
  const plan: CutPlan | null = useMemo(() => {
    if (!beats || photos.length === 0 || trimEnd - trimStart <= 0) return null
    return buildCutPlan({
      beats,
      photoCount: photos.length,
      cutSpeed,
      trimStart,
      trimEnd,
      seed: CUT_PLAN_SEED,
    })
  }, [beats, photos.length, cutSpeed, trimStart, trimEnd])

  const photoAssets: PhotoAsset[] = useMemo(
    () => photos.map(({ id, bitmap, width, height }) => ({ id, bitmap, width, height })),
    [photos],
  )

  const setExportProgress = useCallback((progress: number) => {
    setExportState({ status: 'exporting', progress })
  }, [])

  // Re-export starts from a 'done' state holding a live mp4 blob URL. Revoke it here,
  // before the state is overwritten, or every repeat export leaks the prior blob.
  const beginExport = useCallback(() => {
    setExportState((prev) => {
      if (prev.status === 'done') URL.revokeObjectURL(prev.url)
      return { status: 'exporting', progress: 0 }
    })
  }, [])

  const finishExport = useCallback((blob: Blob) => {
    setExportState((prev) => {
      if (prev.status === 'done') URL.revokeObjectURL(prev.url)
      return { status: 'done', url: URL.createObjectURL(blob) }
    })
  }, [])

  const failExport = useCallback((message: string) => {
    setExportState({ status: 'error', message })
  }, [])

  return {
    photos,
    song,
    analysis,
    photoError,
    cutSpeed,
    trimStart,
    trimEnd,
    exportState,
    plan,
    photoAssets,
    beats,
    addFiles,
    removePhoto,
    reorderPhotos,
    setCutSpeed,
    setTrim,
    beginExport,
    setExportProgress,
    finishExport,
    failExport,
  }
}
