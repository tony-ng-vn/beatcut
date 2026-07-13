import { useCallback, useEffect, useRef, useState } from 'react'
import { OUT_WIDTH, OUT_HEIGHT, FPS } from '../constants'
import { renderFrame } from '../render/renderFrame'
import type { CutPlan, PhotoAsset } from '../types'

export interface CanvasPlayerProps {
  plan: CutPlan
  photos: PhotoAsset[]
  audioUrl: string
  trimStart: number
  trimEnd: number
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${rem.toString().padStart(2, '0')}`
}

export function CanvasPlayer(props: CanvasPlayerProps) {
  const { plan, photos, audioUrl, trimStart, trimEnd } = props
  const duration = Math.max(0, trimEnd - trimStart)

  const audioRef = useRef<HTMLAudioElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentT, setCurrentT] = useState(0)

  const draw = useCallback(
    (t: number) => {
      const ctx = canvasRef.current?.getContext('2d')
      if (ctx) renderFrame(ctx, plan, photos, t)
    },
    [plan, photos],
  )

  // A shrinking trim window (dragging the end handle in) can leave a paused seek
  // position past the new end, so the slider thumb and time label read out of range.
  // Pull it back to the new duration; the redraw effect below repaints the clamped frame.
  useEffect(() => {
    setCurrentT((t) => (t > duration ? duration : t))
  }, [duration])

  // Static redraw on mount, seek, and plan/photo changes. During playback the rAF
  // loop owns drawing, so skip here to avoid double work and stale frames.
  useEffect(() => {
    if (!isPlaying) draw(currentT)
  }, [draw, currentT, isPlaying])

  // rAF loop is the sole clock while playing and the sole end-of-range reset path.
  useEffect(() => {
    if (!isPlaying) return
    const audio = audioRef.current
    if (!audio) return
    let raf = 0
    const tick = () => {
      const t = audio.currentTime - trimStart
      if (t >= duration || audio.ended) {
        audio.pause()
        audio.currentTime = trimStart
        setCurrentT(0)
        draw(0)
        setIsPlaying(false)
        return
      }
      setCurrentT(t)
      draw(t)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, draw, duration, trimStart])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      setIsPlaying(false)
      return
    }
    // Restart from the trim start if playback is parked at or past the end.
    if (audio.currentTime - trimStart >= duration - 1e-3 || audio.currentTime < trimStart) {
      audio.currentTime = trimStart
      setCurrentT(0)
    }
    // The catch is load-bearing: without it a rejected play() would leave isPlaying
    // true and the rAF loop spinning on a frozen currentTime that never reaches the end.
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false))
  }, [isPlaying, duration, trimStart])

  const onSeek = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const t = Number(e.target.value)
      const audio = audioRef.current
      if (audio) audio.currentTime = trimStart + t
      setCurrentT(t)
    },
    [trimStart],
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.code !== 'Space') return
      const tag = (e.target as HTMLElement).tagName
      // Let the button and range input handle Space themselves (click / scrub).
      if (tag === 'BUTTON' || tag === 'INPUT') return
      e.preventDefault()
      togglePlay()
    },
    [togglePlay],
  )

  return (
    <div
      onKeyDown={onKeyDown}
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, maxHeight: '100%' }}
    >
      <canvas
        ref={canvasRef}
        width={OUT_WIDTH}
        height={OUT_HEIGHT}
        style={{
          display: 'block',
          width: 'auto',
          height: 'auto',
          maxWidth: '100%',
          maxHeight: '100%',
          aspectRatio: '9 / 16',
          background: '#000000',
        }}
      />
      <audio ref={audioRef} src={audioUrl} preload="auto" />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
        <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause' : 'Play'}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <input
          type="range"
          min={0}
          max={duration}
          step={1 / FPS}
          value={currentT}
          onChange={onSeek}
          aria-label="Seek"
          style={{ flex: 1 }}
        />
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: '5ch', textAlign: 'right' }}>
          {formatTime(currentT)} / {formatTime(duration)}
        </span>
      </div>
    </div>
  )
}
