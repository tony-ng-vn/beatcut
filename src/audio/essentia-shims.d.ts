// essentia.js ships no type declarations for its deep ES builds. We import the
// base64-embedded ES modules directly (see analysis.worker.ts) to keep the ~2.5MB
// wasm out of the main bundle, so declare them as untyped modules for strict tsc.

declare module 'essentia.js/dist/essentia-wasm.es.js' {
  // Emscripten module object; wasm is loaded async (see calledRun/onRuntimeInitialized).
  export const EssentiaWASM: any
}

declare module 'essentia.js/dist/essentia.js-core.es.js' {
  const Essentia: any
  export default Essentia
}
