import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import './ui.css'

interface WaveformTrimProps {
  peaks: number[]
  duration: number
  trimStart: number
  trimEnd: number
  onChange(start: number, end: number): void
}

const MIN_WINDOW_S = 3
const CANVAS_HEIGHT = 96

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const mm = Math.floor(s / 60)
  const ss = s % 60
  return `${mm}:${ss.toString().padStart(2, '0')}`
}

function clamp(t: number, min: number, max: number): number {
  return Math.min(Math.max(t, min), max)
}

export function WaveformTrim({ peaks, duration, trimStart, trimEnd, onChange }: WaveformTrimProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const dragRef = useRef<'start' | 'end' | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = CANVAS_HEIGHT * dpr
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, CANVAS_HEIGHT)

    const barCount = peaks.length
    if (barCount === 0) return
    const barGap = 2
    const barWidth = Math.max(1, width / barCount - barGap)
    const mid = CANVAS_HEIGHT / 2

    for (let i = 0; i < barCount; i++) {
      const peak = peaks[i]
      const barHeight = Math.max(2, peak * (CANVAS_HEIGHT - 8))
      const x = (i / barCount) * width
      const t = duration > 0 ? (i / barCount) * duration : 0
      const excluded = t < trimStart || t > trimEnd
      ctx.fillStyle = excluded ? 'rgba(255,255,255,0.15)' : '#7c5cff'
      ctx.fillRect(x, mid - barHeight / 2, barWidth, barHeight)
    }
  }, [peaks, width, duration, trimStart, trimEnd])

  const pxFromTime = useCallback((t: number) => (duration > 0 ? (t / duration) * width : 0), [duration, width])
  const timeFromPx = useCallback((px: number) => (width > 0 ? (px / width) * duration : 0), [duration, width])

  function handlePointerDown(handle: 'start' | 'end') {
    return (e: PointerEvent<HTMLDivElement>) => {
      dragRef.current = handle
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }

  function handlePointerMove(handle: 'start' | 'end') {
    return (e: PointerEvent<HTMLDivElement>) => {
      if (dragRef.current !== handle || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const t = clamp(timeFromPx(e.clientX - rect.left), 0, duration)
      if (handle === 'start') {
        onChange(clamp(t, 0, trimEnd - MIN_WINDOW_S), trimEnd)
      } else {
        onChange(trimStart, clamp(t, trimStart + MIN_WINDOW_S, duration))
      }
    }
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    dragRef.current = null
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  function handleKeyDown(handle: 'start' | 'end') {
    return (e: KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 5 : 0.5
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        if (handle === 'start') onChange(clamp(trimStart - step, 0, trimEnd - MIN_WINDOW_S), trimEnd)
        else onChange(trimStart, clamp(trimEnd - step, trimStart + MIN_WINDOW_S, duration))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (handle === 'start') onChange(clamp(trimStart + step, 0, trimEnd - MIN_WINDOW_S), trimEnd)
        else onChange(trimStart, clamp(trimEnd + step, trimStart + MIN_WINDOW_S, duration))
      }
    }
  }

  const startPx = pxFromTime(trimStart)
  const endPx = pxFromTime(trimEnd)

  return (
    <div className="waveform-trim">
      <div className="waveform-trim-track" ref={containerRef}>
        <canvas ref={canvasRef} className="waveform-trim-canvas" style={{ width: '100%', height: CANVAS_HEIGHT }} />
        <div className="waveform-trim-dim waveform-trim-dim-left" style={{ width: startPx }} aria-hidden="true" />
        <div className="waveform-trim-dim waveform-trim-dim-right" style={{ left: endPx, right: 0 }} aria-hidden="true" />
        <div
          className="waveform-trim-handle waveform-trim-handle-start"
          style={{ left: startPx }}
          role="slider"
          tabIndex={0}
          aria-label="Trim start"
          aria-valuemin={0}
          aria-valuemax={trimEnd}
          aria-valuenow={trimStart}
          aria-valuetext={formatTime(trimStart)}
          onPointerDown={handlePointerDown('start')}
          onPointerMove={handlePointerMove('start')}
          onPointerUp={handlePointerUp}
          onKeyDown={handleKeyDown('start')}
        />
        <div
          className="waveform-trim-handle waveform-trim-handle-end"
          style={{ left: endPx }}
          role="slider"
          tabIndex={0}
          aria-label="Trim end"
          aria-valuemin={trimStart}
          aria-valuemax={duration}
          aria-valuenow={trimEnd}
          aria-valuetext={formatTime(trimEnd)}
          onPointerDown={handlePointerDown('end')}
          onPointerMove={handlePointerMove('end')}
          onPointerUp={handlePointerUp}
          onKeyDown={handleKeyDown('end')}
        />
      </div>
      <div className="waveform-trim-labels">
        <span className="waveform-trim-label" style={{ left: startPx }}>{formatTime(trimStart)}</span>
        <span className="waveform-trim-label" style={{ left: endPx }}>{formatTime(trimEnd)}</span>
      </div>
    </div>
  )
}
