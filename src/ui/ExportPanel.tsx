import './ui.css'

interface ExportPanelProps {
  state: 'idle' | 'exporting' | 'done' | 'error'
  progress: number
  error?: string
  downloadUrl?: string
  onExport(): void
}

export function ExportPanel({ state, progress, error, downloadUrl, onExport }: ExportPanelProps) {
  const percent = Math.round(clamp01(progress) * 100)
  const busy = state === 'exporting'

  return (
    <div className="export-panel">
      <button type="button" className="export-panel-button" onClick={onExport} disabled={busy}>
        {state === 'error' ? 'Retry export' : state === 'done' ? 'Export again' : 'Export'}
      </button>

      {(state === 'exporting' || state === 'done') && (
        <div
          className="export-panel-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Export progress"
        >
          <div className="export-panel-progress-fill" style={{ width: `${percent}%` }} />
          <span className="export-panel-progress-label">{percent}%</span>
        </div>
      )}

      {state === 'done' && downloadUrl && (
        <a className="export-panel-download" href={downloadUrl} download="beatcut.mp4">
          Download beatcut.mp4
        </a>
      )}

      {state === 'error' && (
        <p className="export-panel-error" role="alert">
          {error ?? 'Export failed. Try again.'}
        </p>
      )}
    </div>
  )
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}
