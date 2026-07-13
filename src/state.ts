import { useCallback, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { fetchPreviewAudio } from './music/itunes'
import type { SongResult } from './music/itunes'
import { computePeaks } from './audio/peaks'
import { buildCutPlan, countSegments } from './planner/cutPlan'
import { exportVideo } from './export/exportVideo'
import { decodePhoto, disposePhoto } from './photos'
import type { PhotoItem } from './photos'
import { errorMessage } from './lib/errors'
import { clamp } from './lib/math'
import { MIN_TRIM_WINDOW_S } from './constants'
import type { BeatAnalysis, CutSpeed } from './types'

const CUT_PLAN_SEED = 1
const WAVEFORM_BUCKETS = 200
// Trim tweaks on the result screen re-render after the handles settle, not per drag tick.
const TRIM_REMAKE_DEBOUNCE_MS = 700

export type Step = 'song' | 'photos' | 'making' | 'result'
export type MakingStage = 'listening' | 'cutting'

interface Prep {
  audio: AudioBuffer
  beats: BeatAnalysis
}

interface MakingState {
  stage: MakingStage
  progress: number // 0..1, meaningful during 'cutting'
  error: string | null
}

interface Trim {
  start: number
  end: number
}

// State plus an always-in-sync ref, for values async flows must read fresh.
// React updater functions run at render time, too late for handlers that
// immediately kick off a re-make.
function useStateRef<T>(initial: T): [T, MutableRefObject<T>, (next: T) => void] {
  const [value, setValue] = useState<T>(initial)
  const ref = useRef<T>(initial)
  const set = useCallback((next: T) => {
    ref.current = next
    setValue(next)
  }, [])
  return [value, ref, set]
}

export function useProjectState() {
  const [step, setStep] = useState<Step>('song')
  const [song, setSong] = useState<SongResult | null>(null)
  const [photos, photosRef, commitPhotos] = useStateRef<PhotoItem[]>([])
  const [cutSpeed, cutSpeedRef, commitCutSpeed] = useStateRef<CutSpeed>('normal')
  const [trim, trimRef, commitTrim] = useStateRef<Trim | null>(null)
  const [making, setMaking] = useState<MakingState>({ stage: 'listening', progress: 0, error: null })
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  // Set when a drop's images all fail to decode, so the UI can explain the silence.
  const [photoError, setPhotoError] = useState<string | null>(null)
  // Decode progress for the current drop; null when nothing is in flight. Large or
  // numerous photos take real time to decode/downscale, and a silent wait reads as broken.
  const [photoUpload, setPhotoUpload] = useState<{ done: number; total: number } | null>(null)
  // Analysis products the UI needs directly: beat data for planning, waveform peaks
  // and duration for the trim control. Null until prep resolves.
  const [songData, setSongData] = useState<{
    beats: BeatAnalysis
    duration: number
    peaks: number[]
  } | null>(null)

  // Preview fetch + beat analysis starts the moment a song is chosen and runs while
  // the user picks photos; makeVideo awaits it. The entry identity drops stale prep
  // when the user changes song mid-flight.
  const prepRef = useRef<{ song: SongResult; promise: Promise<Prep> } | null>(null)
  // Guards a stale make (superseded by a tweak re-make) from committing its result.
  const makeRunRef = useRef(0)
  // Cancels the in-flight export when its run is superseded or abandoned.
  const exportAbortRef = useRef<AbortController | null>(null)
  // Guards overlapping addPhotos calls (drop a second batch before the first finishes
  // decoding) from stomping each other's progress readout.
  const photoUploadRunRef = useRef(0)
  const trimRemakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Song duration for trim clamping, readable from callbacks without a stale closure.
  const durationRef = useRef(0)

  const startPrep = useCallback((s: SongResult) => {
    const entry = {
      song: s,
      promise: (async () => {
        const audio = await fetchPreviewAudio(s.previewUrl)
        // Lazy: keeps web-audio-beat-detector and the analysis plumbing out of the
        // main bundle until a song is actually chosen.
        const { analyzeBeats } = await import('./audio/beatEngine')
        const beats = await analyzeBeats(audio)
        return { audio, beats }
      })(),
    }
    prepRef.current = entry
    void entry.promise.then(({ audio, beats }) => {
      if (prepRef.current !== entry) return
      durationRef.current = audio.duration
      setSongData({ beats, duration: audio.duration, peaks: computePeaks(audio, WAVEFORM_BUCKETS) })
      commitTrim({ start: 0, end: audio.duration })
    }, () => {}) // rejection is reported by makeVideo, never as an unhandled rejection
    return entry
  }, [commitTrim])

  const selectSong = useCallback((s: SongResult) => {
    setSong(s)
    setStep('photos')
    setSongData(null)
    commitTrim(null)
    startPrep(s)
  }, [commitTrim, startPrep])

  const changeSong = useCallback(() => {
    setStep('song')
  }, [])

  // Clamped here so a stored trim is valid by construction; consumers never re-clamp.
  const setTrim = useCallback((start: number, end: number) => {
    const duration = durationRef.current
    if (duration <= 0) return
    const s = clamp(start, 0, Math.max(0, duration - MIN_TRIM_WINDOW_S))
    commitTrim({ start: s, end: clamp(end, Math.min(s + MIN_TRIM_WINDOW_S, duration), duration) })
  }, [commitTrim])

  // Segment count is independent of photoCount (photos just cycle); countSegments
  // encodes that as planner API.
  const photoFit = useMemo(() => {
    if (!songData || !trim) return null
    const count = (cutSpeed: CutSpeed) =>
      countSegments({ beats: songData.beats, cutSpeed, trimStart: trim.start, trimEnd: trim.end })
    return { chill: count('chill'), normal: count('normal'), hype: count('hype') }
  }, [songData, trim])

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
  }, [commitPhotos, photosRef])

  const removePhoto = useCallback((id: string) => {
    const prev = photosRef.current
    const target = prev.find((p) => p.id === id)
    if (target) disposePhoto(target)
    commitPhotos(prev.filter((p) => p.id !== id))
  }, [commitPhotos, photosRef])

  const reorderPhotos = useCallback((from: number, to: number) => {
    const prev = photosRef.current
    if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) return
    const next = prev.slice()
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    commitPhotos(next)
  }, [commitPhotos, photosRef])

  const makeVideo = useCallback(async () => {
    const prep = prepRef.current
    if (!prep || photosRef.current.length === 0) return
    const run = ++makeRunRef.current
    exportAbortRef.current?.abort() // stop a superseded encode instead of letting it run out
    setStep('making')
    setMaking({ stage: 'listening', progress: 0, error: null })
    const fail = (err: unknown) => setMaking((prev) => ({ ...prev, error: errorMessage(err) }))

    let audio: AudioBuffer
    let beats: BeatAnalysis
    try {
      ;({ audio, beats } = await prep.promise)
    } catch (err) {
      if (makeRunRef.current !== run) return
      // A failed prep is poisoned forever if kept; refresh it so Retry gets a real attempt.
      startPrep(prep.song)
      fail(err)
      return
    }
    if (makeRunRef.current !== run) return

    try {
      setMaking({ stage: 'cutting', progress: 0, error: null })
      const currentPhotos = photosRef.current
      const { start: trimStart, end: trimEnd } = trimRef.current ?? { start: 0, end: audio.duration }
      const plan = buildCutPlan({
        beats,
        photoCount: currentPhotos.length,
        cutSpeed: cutSpeedRef.current,
        trimStart,
        trimEnd,
        seed: CUT_PLAN_SEED,
      })
      const abort = new AbortController()
      exportAbortRef.current = abort
      const blob = await exportVideo({
        plan,
        photos: currentPhotos,
        audio,
        trimStart,
        trimEnd,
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
      if (makeRunRef.current === run) fail(err)
    }
  }, [cutSpeedRef, photosRef, startPrep, trimRef])

  // Re-render from a result-screen tweak, when there is anything to render.
  const remake = useCallback(() => {
    if (photosRef.current.length > 0 && prepRef.current) void makeVideo()
  }, [makeVideo, photosRef])

  // Walk away from an in-flight make so it can neither flip the step nor keep encoding.
  const abandonMake = useCallback(() => {
    makeRunRef.current++
    exportAbortRef.current?.abort()
  }, [])

  const changeCutSpeed = useCallback((v: CutSpeed) => {
    commitCutSpeed(v)
    remake()
  }, [commitCutSpeed, remake])

  // Dragging a trim handle fires onChange per pointer move; remaking on every tick
  // would spawn an encode per pixel. Re-render only after the handles settle.
  const setTrimAndRemake = useCallback((start: number, end: number) => {
    setTrim(start, end)
    if (trimRemakeTimerRef.current) clearTimeout(trimRemakeTimerRef.current)
    trimRemakeTimerRef.current = setTimeout(() => {
      trimRemakeTimerRef.current = null
      remake()
    }, TRIM_REMAKE_DEBOUNCE_MS)
  }, [remake, setTrim])

  const reorderAndRemake = useCallback((from: number, to: number) => {
    reorderPhotos(from, to)
    void makeVideo()
  }, [makeVideo, reorderPhotos])

  // Removing the last photo from the result screen has nothing left to render;
  // fall back to the photos step instead of remaking.
  const removeAndRemake = useCallback((id: string) => {
    removePhoto(id)
    if (photosRef.current.length > 0) {
      void makeVideo()
    } else {
      abandonMake()
      setStep('photos')
    }
  }, [abandonMake, makeVideo, photosRef, removePhoto])

  const backToPhotos = useCallback(() => {
    abandonMake()
    setStep('photos')
  }, [abandonMake])

  const startOver = useCallback(() => {
    abandonMake()
    photoUploadRunRef.current++ // abandon any in-flight decode progress readout
    if (trimRemakeTimerRef.current) {
      clearTimeout(trimRemakeTimerRef.current)
      trimRemakeTimerRef.current = null
    }
    for (const p of photosRef.current) disposePhoto(p)
    commitPhotos([])
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    setSong(null)
    prepRef.current = null
    durationRef.current = 0
    setPhotoError(null)
    setPhotoUpload(null)
    setSongData(null)
    commitTrim(null)
    commitCutSpeed('normal')
    setMaking({ stage: 'listening', progress: 0, error: null })
    setStep('song')
  }, [abandonMake, commitCutSpeed, commitPhotos, commitTrim, photosRef])

  return {
    step,
    song,
    songData,
    trim,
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
    setTrim,
    setTrimAndRemake,
    makeVideo,
    changeCutSpeed,
    reorderAndRemake,
    removeAndRemake,
    backToPhotos,
    startOver,
  }
}
