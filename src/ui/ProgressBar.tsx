import './ui.css'

interface ProgressBarProps {
  fraction: number // 0..1
  label: string    // aria-label; also rendered as text when showLabel
  showLabel?: boolean
}

export function ProgressBar({ fraction, label, showLabel = false }: ProgressBarProps) {
  const percent = Math.round(fraction * 100)
  return (
    <div
      className="progress-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className="progress-bar-track">
        <div className="progress-bar-fill" style={{ width: `${percent}%` }} />
      </div>
      {showLabel && <span className="progress-bar-label">{label}</span>}
    </div>
  )
}
