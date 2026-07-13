// Module worker: runs essentia RhythmExtractor2013 off the main thread and frees every
// wasm allocation. Receives mono 44.1k PCM (transferred), posts { bpm, ticks } or { error }.
//
// This file is type-checked under the app's DOM lib (no WebWorker lib), so we use the
// (message, options) postMessage overload rather than the positional-transfer form, and
// never reference WebWorker-only globals by their worker types.

interface AnalyzeRequest {
  pcm: Float32Array
}

type AnalyzeResult = { bpm: number; ticks: number[] } | { error: string }

async function loadEssentia(): Promise<any> {
  // Deep-import the base64-embedded ES builds so the ~2.5MB wasm stays a lazy chunk.
  const { EssentiaWASM } = await import('essentia.js/dist/essentia-wasm.es.js')
  const { default: Essentia } = await import('essentia.js/dist/essentia.js-core.es.js')

  // Non-MODULARIZE emscripten build: wasm instantiates async. Resolve once the runtime
  // is ready, or immediately if it already ran before our hook is attached.
  await new Promise<void>((resolve) => {
    const wasm = EssentiaWASM as { calledRun?: boolean; onRuntimeInitialized?: () => void }
    if (wasm.calledRun) {
      resolve()
      return
    }
    const prev = wasm.onRuntimeInitialized
    wasm.onRuntimeInitialized = () => {
      if (prev) prev()
      resolve()
    }
  })

  return new Essentia(EssentiaWASM)
}

async function analyze(pcm: Float32Array): Promise<AnalyzeResult> {
  const essentia = await loadEssentia()
  // Every arrayToVector and every returned vector allocates on the wasm heap; delete all
  // of them or repeated analyses exhaust memory.
  let vec: any
  let result: any
  try {
    vec = essentia.arrayToVector(pcm)
    result = essentia.RhythmExtractor2013(vec, 208, 'degara', 40)
    const ticks = Array.from(essentia.vectorToArray(result.ticks) as Float32Array)
    const bpm = result.bpm as number
    return { bpm, ticks }
  } finally {
    if (result) {
      result.ticks?.delete?.()
      result.estimates?.delete?.()
      result.bpmIntervals?.delete?.()
    }
    vec?.delete?.()
    essentia.shutdown?.()
  }
}

self.addEventListener('message', (event: MessageEvent) => {
  const { pcm } = event.data as AnalyzeRequest
  analyze(pcm)
    .then((result) => self.postMessage(result))
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err)
      self.postMessage({ error: message } satisfies AnalyzeResult)
    })
})
