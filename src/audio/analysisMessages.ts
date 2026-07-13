// Message contract between beatEngine and analysis.worker, shared so the two sides
// cannot drift apart (mirrors export/workerMessages.ts).

export interface AnalyzeRequest {
  pcm: Float32Array
}

export type AnalyzeResult = { bpm: number; ticks: number[] } | { error: string }
