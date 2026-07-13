import { useEffect, useState } from 'react'
import type { SongResult } from '../music/itunes'
import type { MakingStage } from '../state'
import './ui.css'

interface WorkingScreenProps {
  stage: MakingStage
  progress: number
  song: SongResult
  error: string | null
  onRetry(): void
  onBack(): void
}

// Rotating captions per stage keep the wait feeling alive; the real signal is the
// stage itself (analysis vs encode) plus the encode progress bar.
const CAPTIONS: Record<MakingStage, string[]> = {
  listening: [
    'Listening for the beat...',
    'Finding the drums...',
    'Counting the bars...',
  ],
  cutting: [
    'Cutting your photos to the beat...',
    'Lining up every hit...',
    'Rendering your video...',
  ],
}

const CAPTION_ROTATE_MS = 2200
const EQ_BARS = 7

export function WorkingScreen({ stage, progress, song, error, onRetry, onBack }: WorkingScreenProps) {
  const [captionIndex, setCaptionIndex] = useState(0)

  useEffect(() => {
    setCaptionIndex(0)
    if (error) return
    const timer = setInterval(() => setCaptionIndex((i) => i + 1), CAPTION_ROTATE_MS)
    return () => clearInterval(timer)
  }, [stage, error])

  const captions = CAPTIONS[stage]
  const caption = captions[captionIndex % captions.length]

  if (error) {
    return (
      <div className="working" role="alert">
        <p className="working-error-title">That did not work</p>
        <p className="working-error-body">{error}</p>
        <div className="working-actions">
          <button type="button" className="working-button" onClick={onRetry}>
            Try again
          </button>
          <button type="button" className="working-button working-button-ghost" onClick={onBack}>
            Back to photos
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="working" role="status" aria-live="polite">
      <div className="working-art-wrap">
        {song.artworkUrl ? (
          <img className="working-art" src={song.artworkUrl} alt="" />
        ) : (
          <div className="working-art working-art-empty" aria-hidden="true" />
        )}
        <div className="working-eq" aria-hidden="true">
          {Array.from({ length: EQ_BARS }, (_, i) => (
            <span key={i} className="working-eq-bar" style={{ animationDelay: `${i * 0.13}s` }} />
          ))}
        </div>
      </div>

      <p className="working-song">
        {song.trackName} <span className="working-artist">- {song.artistName}</span>
      </p>
      <p className="working-caption">{caption}</p>

      {stage === 'cutting' && (
        <div
          className="working-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-label="Rendering progress"
        >
          <div className="working-progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </div>
  )
}
