import { describe, expect, it } from 'vitest'
import { mapItunesResults } from './itunes'

function raw(overrides: Record<string, unknown> = {}) {
  return {
    trackId: 42,
    trackName: 'One More Time',
    artistName: 'Daft Punk',
    artworkUrl100:
      'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/fd/4a/77/dj.qrikkdwj.jpg/100x100bb.jpg',
    previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
    ...overrides,
  }
}

describe('mapItunesResults', () => {
  it('maps the fields the app needs', () => {
    const songs = mapItunesResults({ results: [raw()] })
    expect(songs).toHaveLength(1)
    expect(songs[0]).toMatchObject({
      trackId: 42,
      trackName: 'One More Time',
      artistName: 'Daft Punk',
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
    })
  })

  it('upgrades artwork from 100x100 to 400x400 for sharp display', () => {
    const songs = mapItunesResults({ results: [raw()] })
    expect(songs[0].artworkUrl).toContain('400x400bb.jpg')
    expect(songs[0].artworkUrl).not.toContain('100x100bb.jpg')
  })

  it('drops results without a preview url - they cannot be used at all', () => {
    const songs = mapItunesResults({
      results: [raw(), raw({ trackId: 7, previewUrl: undefined })],
    })
    expect(songs.map((s) => s.trackId)).toEqual([42])
  })

  it('drops results missing id or names rather than rendering broken rows', () => {
    const songs = mapItunesResults({
      results: [raw({ trackId: undefined }), raw({ trackName: undefined }), raw({ trackId: 9 })],
    })
    expect(songs.map((s) => s.trackId)).toEqual([9])
  })

  it('keeps a usable empty artwork string when artwork is missing', () => {
    const songs = mapItunesResults({ results: [raw({ artworkUrl100: undefined })] })
    expect(songs[0].artworkUrl).toBe('')
  })

  it('handles a malformed payload without throwing', () => {
    expect(mapItunesResults({})).toEqual([])
    expect(mapItunesResults({ results: 'nope' })).toEqual([])
  })

  it('skips null and primitive entries instead of throwing on the whole batch', () => {
    const songs = mapItunesResults({ results: [null, 42, 'junk', raw()] })
    expect(songs.map((s) => s.trackId)).toEqual([42])
  })
})
