import { useEffect, useRef, useState } from 'react'
import { searchSongs } from '../music/itunes'
import type { SongResult } from '../music/itunes'
import './ui.css'

interface SongSearchProps {
  onSelect(song: SongResult): void
}

const DEBOUNCE_MS = 350

type SearchState =
  | { status: 'idle' }
  | { status: 'searching' }
  | { status: 'results'; songs: SongResult[] }
  | { status: 'error'; message: string }

export function SongSearch({ onSelect }: SongSearchProps) {
  const [term, setTerm] = useState('')
  const [state, setState] = useState<SearchState>({ status: 'idle' })
  const [auditioningId, setAuditioningId] = useState<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // One shared element so only a single preview ever plays at a time.
  const auditionRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    abortRef.current?.abort()
    const trimmed = term.trim()
    if (trimmed.length < 2) {
      setState({ status: 'idle' })
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setState({ status: 'searching' })
    const timer = setTimeout(async () => {
      try {
        const songs = await searchSongs(trimmed, controller.signal)
        if (!controller.signal.aborted) setState({ status: 'results', songs })
      } catch (err) {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Search failed. Check your connection.',
        })
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [term])

  // Stop any playing audition when the component unmounts (e.g. song selected).
  useEffect(() => {
    return () => {
      auditionRef.current?.pause()
    }
  }, [])

  function toggleAudition(song: SongResult) {
    if (!auditionRef.current) {
      auditionRef.current = new Audio()
      auditionRef.current.addEventListener('ended', () => setAuditioningId(null))
    }
    const el = auditionRef.current
    if (auditioningId === song.trackId) {
      el.pause()
      setAuditioningId(null)
      return
    }
    // Mark current immediately and guard the async play() outcome, or a slow
    // older click can clobber the state of a newer preview.
    setAuditioningId(song.trackId)
    el.src = song.previewUrl
    void el.play().catch(() => {
      setAuditioningId((cur) => (cur === song.trackId ? null : cur))
    })
  }

  function select(song: SongResult) {
    auditionRef.current?.pause()
    setAuditioningId(null)
    onSelect(song)
  }

  return (
    <div className="song-search">
      <label className="song-search-label" htmlFor="song-search-input">
        Pick a song
      </label>
      <input
        id="song-search-input"
        className="song-search-input"
        type="search"
        placeholder="Search songs or artists..."
        value={term}
        autoFocus
        autoComplete="off"
        onChange={(e) => setTerm(e.target.value)}
      />

      {state.status === 'idle' && (
        <p className="song-search-hint">Videos use the song's 30-second preview clip.</p>
      )}
      {state.status === 'searching' && <p className="song-search-hint">Searching...</p>}
      {state.status === 'error' && <p className="song-search-error">{state.message}</p>}
      {state.status === 'results' && state.songs.length === 0 && (
        <p className="song-search-hint">No songs found for that search.</p>
      )}

      {state.status === 'results' && state.songs.length > 0 && (
        <ul className="song-results" aria-label="Search results">
          {state.songs.map((song) => (
            <li key={song.trackId} className="song-row">
              <button
                type="button"
                className={`song-audition${auditioningId === song.trackId ? ' song-audition-playing' : ''}`}
                aria-label={
                  auditioningId === song.trackId
                    ? `Pause preview of ${song.trackName}`
                    : `Play preview of ${song.trackName}`
                }
                onClick={() => toggleAudition(song)}
              >
                {song.artworkUrl ? (
                  <img className="song-art" src={song.artworkUrl} alt="" loading="lazy" />
                ) : (
                  <span className="song-art song-art-empty" aria-hidden="true" />
                )}
                <span className="song-audition-glyph" aria-hidden="true">
                  {auditioningId === song.trackId ? '| |' : '>'}
                </span>
              </button>
              <div className="song-meta">
                <span className="song-name">{song.trackName}</span>
                <span className="song-artist">{song.artistName}</span>
              </div>
              <button type="button" className="song-select" onClick={() => select(song)}>
                Use this song
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
