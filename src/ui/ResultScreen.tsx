import type { SongResult } from '../music/itunes'
import './ui.css'

interface ResultScreenProps {
  videoUrl: string
  song: SongResult
}

export function ResultScreen({ videoUrl, song }: ResultScreenProps) {
  return (
    <div className="result">
      <video
        className="result-video"
        src={videoUrl}
        controls
        autoPlay
        loop
        playsInline
        aria-label={`Your video cut to ${song.trackName} by ${song.artistName}`}
      />
      <div className="result-bar">
        <p className="result-credit">
          {song.trackName} <span className="result-credit-artist">- {song.artistName}</span>
        </p>
        <a className="bc-pill bc-pill-primary result-download" href={videoUrl} download="beatcut.mp4">
          Download mp4
        </a>
      </div>
    </div>
  )
}
