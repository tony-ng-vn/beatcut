# beatcut

Search a song, drop in photos, get back a video that cuts every photo exactly on the beat.

beatcut is a fully client-side web app: analysis and video encoding happen in the browser, and your photos never leave your machine.
Songs come from Apple's iTunes catalog as 30-second preview clips, which is exactly the length a TikTok/Reels video wants.

## How it works (user's view)

1. Search for a song by name or artist and pick one from the results (you can audition previews inline).
2. Drop in the photos you want cut to it.
3. Hit "Make my video" and watch the app work: it listens for the beat, lines up your photos, and renders the video with a live progress animation.
4. Land on the finished video: play it, download the mp4 (1080x1920, 9:16), or tweak it - cut speed (chill / normal / hype) and photo order re-render on the spot.

## Product decisions (v2 flow)

- Platform: web app, no backend. Static deploy. All processing in the browser.
- Song source: iTunes Search API 30-second previews. No audio upload; search is the only way in.
- Beat mapping: cuts land on detected beats; chill cuts on downbeats, normal every 2 beats, hype every beat. Cuts land ~30ms early, which reads as on-beat.
- Length: photos loop (with varied crop/zoom so repeats feel fresh) across the full 30s preview.
- Visuals: Ken Burns zoom/pan per photo plus a beat-synced zoom punch. Hard cuts otherwise.
- Output: vertical 9:16, 1080p, photos auto-cropped to fill.
- UX loop: pick song -> add photos -> working animation (real progress, not fake) -> result with tweaks that re-render immediately.

Out of scope: mobile apps, server rendering, full-length songs, energy-adaptive cutting, transition packs, text overlays, accounts, sharing.

## Tech stack

- Vite + React + TypeScript, single-page app, wizard state machine.
- iTunes Search API for song search; previews fetched and decoded in the browser (CORS-friendly, verified).
- essentia.js (WASM, in a worker) for beat detection, with web-audio-beat-detector as the constant-grid fallback.
- WebCodecs via Mediabunny (H.264 + AAC mp4) for export, in a worker with OffscreenCanvas.

The original PRD lives in issue #1; the song-search flow shipped in PR #3.

## Development

```
npm install
npm run dev
```

Note: audio decoding is pinned to 44.1kHz internally; device output rates (e.g. 24kHz bluetooth) must not leak into the encode pipeline.

## Status

Working prototype: search, photos, beat-synced render, and mp4 download all functional in Chrome.
