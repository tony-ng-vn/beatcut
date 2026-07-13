import { useEffect, useState } from 'react'
import { CanvasPlayer } from './preview/CanvasPlayer'
import { DropZone, PhotoStrip, SpeedSlider, WaveformTrim, ExportPanel } from './ui'
import { canExportMp4, exportVideo } from './export/exportVideo'
import { useProjectState } from './state'
import './App.css'

export default function App() {
  const p = useProjectState()
  const [canExport, setCanExport] = useState<boolean | null>(null)

  useEffect(() => {
    let alive = true
    void canExportMp4().then((ok) => {
      if (alive) setCanExport(ok)
    })
    return () => {
      alive = false
    }
  }, [])

  // Leave the hero for the app body once anything happens -- including a failed decode --
  // so beat-analysis and image-decode errors have somewhere to surface.
  const hasContent =
    p.photos.length > 0 || p.song !== null || p.analysis.status !== 'idle' || p.photoError !== null

  async function handleExport() {
    if (!p.plan || !p.song || canExport === false) return
    p.beginExport()
    try {
      const blob = await exportVideo({
        plan: p.plan,
        photos: p.photoAssets,
        audio: p.song.audio,
        trimStart: p.trimStart,
        trimEnd: p.trimEnd,
        onProgress: p.setExportProgress,
      })
      p.finishExport(blob)
    } catch (err) {
      p.failExport(err instanceof Error ? err.message : String(err))
    }
  }

  const exportPanelState = p.exportState.status
  const exportProgress =
    p.exportState.status === 'exporting' ? p.exportState.progress : p.exportState.status === 'done' ? 1 : 0
  const exportError = p.exportState.status === 'error' ? p.exportState.message : undefined
  const downloadUrl = p.exportState.status === 'done' ? p.exportState.url : undefined

  const canRun = canExport !== false

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-title">beatcut</h1>
        <p className="app-tagline">Drop photos and a song. Get a video that cuts on the beat.</p>
      </header>

      {!hasContent ? (
        <div className="app-hero">
          <DropZone onFiles={p.addFiles} hasContent={false} />
        </div>
      ) : (
        <div className="app-body">
          <section className="app-preview" aria-label="Preview">
            <PreviewArea state={p} />
          </section>

          <aside className="app-controls">
            <DropZone onFiles={p.addFiles} hasContent={true} />

            {p.photoError && <p className="app-note app-note-warn">{p.photoError}</p>}

            {p.photos.length > 0 && (
              <PhotoStrip
                photos={p.photos.map((ph) => ({ id: ph.id, url: ph.url }))}
                onReorder={p.reorderPhotos}
                onRemove={p.removePhoto}
              />
            )}

            <SpeedSlider value={p.cutSpeed} onChange={p.setCutSpeed} />

            {p.song && (
              <WaveformTrim
                peaks={p.song.peaks}
                duration={p.song.duration}
                trimStart={p.trimStart}
                trimEnd={p.trimEnd}
                onChange={p.setTrim}
              />
            )}

            {!canRun && (
              <p className="app-note app-note-warn">
                This browser cannot encode mp4 (no H.264 WebCodecs). Try Chrome or a recent Safari to export.
              </p>
            )}

            <ExportPanel
              state={canRun ? exportPanelState : 'idle'}
              progress={exportProgress}
              error={exportError}
              downloadUrl={downloadUrl}
              onExport={handleExport}
            />
          </aside>
        </div>
      )}
    </div>
  )
}

function PreviewArea({ state }: { state: ReturnType<typeof useProjectState> }) {
  const { plan, photoAssets, song, photos, analysis, trimStart, trimEnd } = state

  if (analysis.status === 'analyzing') {
    return <PreviewMessage title="Analyzing beats..." body="Finding the beat grid in your song." />
  }
  if (analysis.status === 'error') {
    return (
      <PreviewMessage
        title="Beat analysis failed"
        body={`${analysis.message}. Add a different song to try again.`}
      />
    )
  }
  if (!song) {
    return <PreviewMessage title="Add a song" body="Drop an audio file to build the beat-synced cut." />
  }
  if (photos.length === 0) {
    return <PreviewMessage title="Add photos" body="Drop some photos and they will cut on the beat." />
  }
  if (!plan) {
    return <PreviewMessage title="Building preview..." body="Getting the cut plan ready." />
  }
  return (
    <CanvasPlayer
      plan={plan}
      photos={photoAssets}
      audioUrl={song.url}
      trimStart={trimStart}
      trimEnd={trimEnd}
    />
  )
}

function PreviewMessage({ title, body }: { title: string; body: string }) {
  return (
    <div className="preview-message">
      <p className="preview-message-title">{title}</p>
      <p className="preview-message-body">{body}</p>
    </div>
  )
}
