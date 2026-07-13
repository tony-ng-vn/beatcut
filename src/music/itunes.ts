// Song search backed by the public iTunes Search API. It serves CORS-enabled JSON
// and 30-second preview clips we can fetch and decode directly in the browser,
// so the whole flow stays client-side (verified live: search, preview fetch, and
// decodeAudioData all work cross-origin without a proxy).

import { AUDIO_SAMPLE_RATE } from '../constants'

export interface SongResult {
  trackId: number
  trackName: string
  artistName: string
  artworkUrl: string
  previewUrl: string
}

const SEARCH_ENDPOINT = 'https://itunes.apple.com/search'
const RESULT_LIMIT = 12

export function mapItunesResults(payload: unknown): SongResult[] {
  const results = (payload as { results?: unknown })?.results
  if (!Array.isArray(results)) return []
  const songs: SongResult[] = []
  for (const r of results) {
    if (typeof r !== 'object' || r === null) continue
    const item = r as Record<string, unknown>
    const trackId = item.trackId
    const trackName = item.trackName
    const artistName = item.artistName
    const previewUrl = item.previewUrl
    if (
      typeof trackId !== 'number' ||
      typeof trackName !== 'string' ||
      typeof artistName !== 'string' ||
      typeof previewUrl !== 'string'
    ) {
      continue
    }
    const artwork100 = typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : ''
    songs.push({
      trackId,
      trackName,
      artistName,
      // Apple serves any square size by rewriting the path segment.
      artworkUrl: artwork100.replace('100x100bb', '400x400bb'),
      previewUrl,
    })
  }
  return songs
}

export async function searchSongs(term: string, signal?: AbortSignal): Promise<SongResult[]> {
  const params = new URLSearchParams({
    term,
    media: 'music',
    entity: 'song',
    limit: String(RESULT_LIMIT),
  })
  const res = await fetch(`${SEARCH_ENDPOINT}?${params}`, { signal })
  if (!res.ok) throw new Error(`Song search failed (${res.status})`)
  return mapItunesResults(await res.json())
}

export async function fetchPreviewAudio(previewUrl: string): Promise<AudioBuffer> {
  const res = await fetch(previewUrl)
  if (!res.ok) throw new Error(`Could not download the song preview (${res.status})`)
  const buf = await res.arrayBuffer()
  // Pin the rate instead of inheriting the output device's. decodeAudioData resamples
  // to the context rate, and low device rates (e.g. 24kHz bluetooth) produce buffers
  // the AAC encoder refuses; analysis assumes the same rate.
  const ctx = new AudioContext({ sampleRate: AUDIO_SAMPLE_RATE })
  try {
    return await ctx.decodeAudioData(buf)
  } finally {
    void ctx.close()
  }
}
