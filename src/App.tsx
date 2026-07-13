import { useEffect, useState } from 'react'
import { DropZone, PhotoStrip, SpeedSlider, SongSearch, WaveformTrim, WorkingScreen, ResultScreen } from './ui'
import { canExportMp4 } from './export/exportVideo'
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

  return (
    <div className="app">
      <header className="app-header">
        <h1 className="app-title">beatcut</h1>
        <p className="app-tagline">Pick a song, add photos, get a video that cuts on the beat.</p>
      </header>

      {p.step === 'song' && (
        <main className="step step-song">
          <StepHeading n={1} title="Find your song" />
          <SongSearch onSelect={p.selectSong} />
        </main>
      )}

      {p.step === 'photos' && p.song && (
        <main className="step step-photos">
          <StepHeading n={2} title="Add your photos" />

          <div className="chosen-song">
            {p.song.artworkUrl && <img className="chosen-song-art" src={p.song.artworkUrl} alt="" />}
            <div className="chosen-song-meta">
              <span className="chosen-song-name">{p.song.trackName}</span>
              <span className="chosen-song-artist">{p.song.artistName}</span>
            </div>
            <button type="button" className="chosen-song-change" onClick={p.changeSong}>
              Change song
            </button>
          </div>

          {p.songData && p.trim && (
            <div className="trim-block">
              <p className="waveform-trim-caption">Choose which part of the song to use</p>
              <WaveformTrim
                peaks={p.songData.peaks}
                duration={p.songData.duration}
                trimStart={p.trim.start}
                trimEnd={p.trim.end}
                onChange={p.setTrim}
              />
            </div>
          )}

          <DropZone onFiles={p.addPhotos} hasContent={p.photos.length > 0} />

          {p.photoUpload && (
            <div
              className="photo-upload-progress"
              role="progressbar"
              aria-label="Adding photos"
              aria-valuemin={0}
              aria-valuemax={p.photoUpload.total}
              aria-valuenow={p.photoUpload.done}
            >
              <div className="photo-upload-progress-track">
                <div
                  className="photo-upload-progress-fill"
                  style={{ width: `${Math.round((p.photoUpload.done / p.photoUpload.total) * 100)}%` }}
                />
              </div>
              <span className="photo-upload-progress-label">
                Adding photos... {p.photoUpload.done}/{p.photoUpload.total}
              </span>
            </div>
          )}

          {p.photoError && <p className="app-note app-note-warn">{p.photoError}</p>}

          {p.photoFit && (
            <p className="app-note app-note-tip">
              This song fits about {p.photoFit.normal} photos with no repeats at normal speed
              ({p.photoFit.chill} on chill, {p.photoFit.hype} on hype).
              {p.photos.length > 0 && p.photos.length < p.photoFit.normal
                ? ` You have ${p.photos.length}, so some will show more than once.`
                : ''}
            </p>
          )}

          {p.photos.length > 0 && (
            <PhotoStrip
              photos={p.photos.map((ph) => ({ id: ph.id, url: ph.url }))}
              onReorder={p.reorderPhotos}
              onRemove={p.removePhoto}
            />
          )}

          {canExport === false && (
            <p className="app-note app-note-warn">
              This browser cannot encode mp4 (no H.264 WebCodecs). Try Chrome or a recent Safari.
            </p>
          )}

          <button
            type="button"
            className="make-button"
            disabled={p.photos.length === 0 || canExport !== true}
            onClick={() => void p.makeVideo()}
          >
            Make my video
          </button>
        </main>
      )}

      {p.step === 'making' && p.song && (
        <main className="step step-making">
          <WorkingScreen
            stage={p.making.stage}
            progress={p.making.progress}
            song={p.song}
            error={p.making.error}
            onRetry={() => void p.makeVideo()}
            onBack={p.backToPhotos}
          />
        </main>
      )}

      {p.step === 'result' && p.song && p.videoUrl && (
        <main className="step step-result">
          <div className="result-layout">
            <ResultScreen videoUrl={p.videoUrl} song={p.song} />
            <aside className="result-tweaks">
              <h2 className="result-tweaks-title">Tweak it</h2>
              <p className="result-tweaks-hint">Changes re-render the video right away.</p>
              <SpeedSlider value={p.cutSpeed} onChange={p.changeCutSpeed} />
              {p.songData && p.trim && (
                <WaveformTrim
                  peaks={p.songData.peaks}
                  duration={p.songData.duration}
                  trimStart={p.trim.start}
                  trimEnd={p.trim.end}
                  onChange={p.setTrimAndRemake}
                />
              )}
              <PhotoStrip
                photos={p.photos.map((ph) => ({ id: ph.id, url: ph.url }))}
                onReorder={p.reorderAndRemake}
                onRemove={p.removeAndRemake}
              />
              <button type="button" className="start-over" onClick={p.startOver}>
                Start over
              </button>
            </aside>
          </div>
        </main>
      )}
    </div>
  )
}

function StepHeading({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="step-heading">
      <span className="step-number" aria-hidden="true">{n}</span>
      {title}
    </h2>
  )
}
