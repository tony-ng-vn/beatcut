import { useCallback, useRef, useState } from 'react'
import { fetchPreviewAudio } from './music/itunes'
import type { SongResult } from './music/itunes'
import { analyzeBeats } from './audio/beatEngine'
import { buildCutPlan } from './planner/cutPlan'
import { exportVideo } from './export/exportVideo'
import type { BeatAnalysis, CutSpeed, PhotoAsset } from './types'

// Cap decoded photos to ~2x output long edge so a big drop does not exhaust memory.
const MAX_LONG_EDGE = 2160
const CUT_PLAN_SEED = 1

export type Step = 'song' | 'photos' | 'making' | 'result'
export type MakingStage = 'listening' | 'cutting'

// A photo carries its decoded bitmap (for render/export) plus an object URL for the thumbnail strip.
export interface PhotoItem extends PhotoAsset {
  url: string
}

interface Prep {
  audio: AudioBuffer
  beats: BeatAnalysis
}

export interface MakingState {
  stage: MakingStage
  progress: number // 0..1, meaningful during 'cutting'
  error: string | null
}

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
  const [step, setStep] = useState<Step>('song')
  const [song, setSong] = useState<SongResult | null>(null)
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [cutSpeed, setCutSpeed] = useState<CutSpeed>('normal')
  const [making, setMaking] = useState<MakingState>({ stage: 'listening', progress: 0, error: null })
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  // Set when a drop's images all fail to decode, so the UI can explain the silence.
  const [photoError, setPhotoError] = useState<string | null>(null)
  // Decode progress for the current drop; null when nothing is in flight. Large or
  // numerous photos take real time to decode/downscale, and a silent wait reads as broken.
  const [photoUpload, setPhotoUpload] = useState<{ done: number; total: number } | null>(null)
  // Segment counts per cut speed, i.e. how many photos fill the song with no repeats.
  const [photoFit, setPhotoFit] = useState<Record<CutSpeed, number> | null>(null)

  // Preview fetch + beat analysis starts the moment a song is chosen and runs while
  // the user picks photos; makeVideo awaits it. Keyed by trackId to drop stale prep
  // when the user changes song mid-flight.
  const prepRef = useRef<{ song: SongResult; promise: Promise<Prep> } | null>(null)
  // Guards a stale make (superseded by a tweak re-make) from committing its result.
  const makeRunRef = useRef(0)
  // Cancels the in-flight export when its run is superseded or abandoned.
  const exportAbortRef = useRef<AbortController | null>(null)
  // Mirrors for values makeVideo must read fresh inside async flows.
  const photosRef = useRef<PhotoItem[]>([])
  const cutSpeedRef = useRef<CutSpeed>('normal')
  // Guards overlapping addPhotos calls (drop a second batch before the first finishes
  // decoding) from stomping each other's progress readout.
  const photoUploadRunRef = useRef(0)

  // The ref is the synchronous source of truth: React updater functions run at
  // render time, too late for handlers that immediately kick off a re-make.
  const commitPhotos = useCallback((next: PhotoItem[]) => {
    photosRef.current = next
    setPhotos(next)
  }, [])

  const startPrep = useCallback((s: SongResult) => {
    const entry = {
      song: s,
      promise: (async () => {
        const audio = await fetchPreviewAudio(s.previewUrl)
        const beats = await analyzeBeats(audio)
        return { audio, beats }
      })(),
    }
    prepRef.current = entry
    // Segment count is independent of photoCount (photos just cycle), so a
    // one-photo plan per speed yields "how many photos fill this song".
    void entry.promise.then(({ audio, beats }) => {
      if (prepRef.current !== entry) return
      const count = (cs: CutSpeed) =>
        buildCutPlan({
          beats,
          photoCount: 1,
          cutSpeed: cs,
          trimStart: 0,
          trimEnd: audio.duration,
          seed: CUT_PLAN_SEED,
        }).segments.length
      setPhotoFit({ chill: count('chill'), normal: count('normal'), hype: count('hype') })
    }, () => {}) // rejection is reported by makeVideo, never as an unhandled rejection
    return entry
  }, [])

  const selectSong = useCallback((s: SongResult) => {
    setSong(s)
    setStep('photos')
    setPhotoFit(null)
    startPrep(s)
  }, [startPrep])

  const changeSong = useCallback(() => {
    setStep('song')
  }, [])

  const addPhotos = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (images.length === 0) return
    const run = ++photoUploadRunRef.current
    let done = 0
    setPhotoUpload({ done: 0, total: images.length })
    const decoded = await Promise.all(
      images.map((f) =>
        decodePhoto(f)
          .catch(() => null) // one bad file must not sink the whole drop
          .finally(() => {
            done++
            if (photoUploadRunRef.current === run) setPhotoUpload({ done, total: images.length })
          }),
      ),
    )
    if (photoUploadRunRef.current === run) setPhotoUpload(null)
    const ok = decoded.filter((p): p is PhotoItem => p !== null)
    if (ok.length > 0) {
      commitPhotos([...photosRef.current, ...ok])
      setPhotoError(null)
    } else {
      setPhotoError('Could not read those images. Try JPG, PNG, or WebP files.')
    }
  }, [commitPhotos])

  const removePhoto = useCallback((id: string) => {
    const prev = photosRef.current
    const target = prev.find((p) => p.id === id)
    if (target) {
      URL.revokeObjectURL(target.url)
      target.bitmap.close()
    }
    commitPhotos(prev.filter((p) => p.id !== id))
  }, [commitPhotos])

  const reorderPhotos = useCallback((from: number, to: number) => {
    const prev = photosRef.current
    if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return
    const next = prev.slice()
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    commitPhotos(next)
  }, [commitPhotos])

  const makeVideo = useCallback(async () => {
    const prep = prepRef.current
    if (!prep || photosRef.current.length === 0) return
    const run = ++makeRunRef.current
    exportAbortRef.current?.abort() // stop a superseded encode instead of letting it run out
    setStep('making')
    setMaking({ stage: 'listening', progress: 0, error: null })

    let audio: AudioBuffer
    let beats: Prep['beats']
    try {
      ;({ audio, beats } = await prep.promise)
    } catch (err) {
      if (makeRunRef.current !== run) return
      // A failed prep is poisoned forever if kept; refresh it so Retry gets a real attempt.
      startPrep(prep.song)
      setMaking((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : String(err),
      }))
      return
    }
    if (makeRunRef.current !== run) return

    try {
      setMaking({ stage: 'cutting', progress: 0, error: null })
      const currentPhotos = photosRef.current
      const plan = buildCutPlan({
        beats,
        photoCount: currentPhotos.length,
        cutSpeed: cutSpeedRef.current,
        trimStart: 0,
        trimEnd: audio.duration,
        seed: CUT_PLAN_SEED,
      })
      const abort = new AbortController()
      exportAbortRef.current = abort
      const blob = await exportVideo({
        plan,
        photos: currentPhotos.map(({ id, bitmap, width, height }) => ({ id, bitmap, width, height })),
        audio,
        trimStart: 0,
        trimEnd: audio.duration,
        signal: abort.signal,
        onProgress: (progress) => {
          if (makeRunRef.current === run) setMaking({ stage: 'cutting', progress, error: null })
        },
      })
      if (makeRunRef.current !== run) return // superseded by a newer make; drop this blob
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return URL.createObjectURL(blob)
      })
      setStep('result')
    } catch (err) {
      if (makeRunRef.current !== run) return
      setMaking((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : String(err),
      }))
    }
  }, [startPrep])

  // Result-screen tweaks re-render immediately with the same working animation.
  const changeCutSpeed = useCallback((v: CutSpeed) => {
    setCutSpeed(v)
    cutSpeedRef.current = v
    if (photosRef.current.length > 0 && prepRef.current) void makeVideo()
  }, [makeVideo])

  const reorderAndRemake = useCallback((from: number, to: number) => {
    reorderPhotos(from, to)
    void makeVideo()
  }, [reorderPhotos, makeVideo])

  // Removing the last photo from the result screen has nothing left to render;
  // fall back to the photos step instead of remaking.
  const removeAndRemake = useCallback((id: string) => {
    removePhoto(id)
    if (photosRef.current.length > 0) {
      void makeVideo()
    } else {
      makeRunRef.current++ // abandon any in-flight make
      exportAbortRef.current?.abort()
      setStep('photos')
    }
  }, [removePhoto, makeVideo])

  const backToPhotos = useCallback(() => {
    makeRunRef.current++ // abandon any in-flight make so it cannot flip the step later
    exportAbortRef.current?.abort()
    setStep('photos')
  }, [])

  const startOver = useCallback(() => {
    makeRunRef.current++
    photoUploadRunRef.current++ // abandon any in-flight decode progress readout
    exportAbortRef.current?.abort()
    for (const p of photosRef.current) {
      URL.revokeObjectURL(p.url)
      p.bitmap.close()
    }
    commitPhotos([])
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setSong(null)
    prepRef.current = null
    setPhotoError(null)
    setPhotoFit(null)
    setPhotoUpload(null)
    setCutSpeed('normal')
    cutSpeedRef.current = 'normal'
    setMaking({ stage: 'listening', progress: 0, error: null })
    setStep('song')
  }, [commitPhotos])

  return {
    step,
    song,
    photos,
    photoError,
    photoUpload,
    photoFit,
    cutSpeed,
    making,
    videoUrl,
    selectSong,
    changeSong,
    addPhotos,
    removePhoto,
    reorderPhotos,
    makeVideo,
    changeCutSpeed,
    reorderAndRemake,
    removeAndRemake,
    backToPhotos,
    startOver,
  }
}
