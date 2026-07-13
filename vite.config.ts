import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // ES worker output keeps dynamic imports inside workers (the wasm AAC fallback)
  // as separate lazy chunks instead of inlining them for everyone.
  worker: { format: 'es' },
  // Pre-bundle deps that only load mid-flow (workers, dynamic imports); discovering
  // them on first use makes the dev server force a full page reload, wiping the wizard.
  optimizeDeps: {
    include: [
      'mediabunny',
      '@mediabunny/aac-encoder',
      // the analysis worker deep-imports these exact dist files
      'essentia.js/dist/essentia-wasm.es.js',
      'essentia.js/dist/essentia.js-core.es.js',
      'web-audio-beat-detector',
    ],
  },
})
