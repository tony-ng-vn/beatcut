# beatcut

Drop in photos and a song. Get back a video that cuts every photo exactly on the beat.

beatcut is a fully client-side web app: your photos and music never leave the browser.
It listens to the song, finds the beats, and builds a vertical video where every cut lands on the music.

## How it works (user's view)

1. Drag photos and one audio file (mp3/m4a/wav) into the page.
2. The app analyzes the song and instantly plays a live preview: photos cutting on the beat, with slow Ken Burns motion and a zoom punch on each cut.
3. Adjust one "cut speed" slider (chill / normal / hype), drag photos to reorder, and trim the song on a waveform if you only want the chorus.
4. Hit Export and download a 1080x1920 (9:16) mp4 ready for TikTok / Reels / Shorts.

## Product decisions (v1)

- Platform: web app, no backend. Static deploy. All processing in the browser.
- Beat mapping: cuts land on detected beats, defaulting to every 2-4 beats; the cut speed slider changes density. Cuts never fall between beats.
- Length: photos loop (with varied crop/zoom so repeats feel fresh) until the trimmed song ends. Output always covers the full trimmed song.
- Visuals: Ken Burns zoom/pan per photo plus a beat-synced zoom punch. Hard cuts otherwise. No transition pack in v1.
- Output: vertical 9:16, 1080p, photos auto-cropped to fill.
- UX loop: instant canvas preview with real audio first; the slow mp4 encode only runs on Export.

Out of scope for v1: mobile apps, server rendering, energy-adaptive cutting, transition packs, text overlays, accounts, sharing.

## Tech stack

- Vite + React + TypeScript, single-page app.
- essentia.js (WASM, in a worker) for beat detection, with web-audio-beat-detector as the constant-grid fallback.
- Canvas 2D for the live preview renderer, synced to an audio element.
- WebCodecs via Mediabunny (H.264 + AAC mp4) for export, in a worker with OffscreenCanvas.

See the first issue in this repo for the full PRD and technical plan.

## Development

```
npm install
npm run dev
```

## Status

Prototype in planning. The PRD lives in issue #1.
