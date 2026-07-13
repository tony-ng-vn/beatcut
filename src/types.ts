export type CutSpeed = 'chill' | 'normal' | 'hype'  // 4 / 2 / 1 beats per cut

export interface BeatAnalysis {
  bpm: number
  beats: number[]        // beat timestamps in seconds over the whole source track, ascending
  downbeatPhase: number  // 0..3; beats[downbeatPhase] is a bar start (4/4 assumed)
  confidence: number     // 0..1 normalized
  source: 'essentia' | 'grid'
}

export interface KenBurns {
  fromScale: number
  toScale: number
  fromX: number  // pan center offset, -1..1 of the slack after cover-crop
  fromY: number
  toX: number
  toY: number
}

export interface Segment {
  photoIndex: number
  start: number      // seconds on the OUTPUT timeline (0 = trimStart of the song)
  end: number
  kenBurns: KenBurns
  punchScale: number // extra zoom multiplier at segment start, decaying to 1 over PUNCH_DURATION_S
}

export interface CutPlan {
  segments: Segment[]  // contiguous, sorted, segments[0].start === 0
  duration: number     // === trimEnd - trimStart
}

export interface CutPlanInput {
  beats: BeatAnalysis
  photoCount: number
  cutSpeed: CutSpeed
  trimStart: number  // seconds into the source song
  trimEnd: number
  seed: number       // deterministic ken burns variation, incl. varied crops when photos repeat
}

export interface PhotoAsset {
  id: string
  bitmap: ImageBitmap
  width: number
  height: number
}
