import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const projectRoot = dirname(fileURLToPath(import.meta.url))
const workletFiles = ['karplus-core.js', 'karplus-processor.js']

/** Copy the static AudioWorklet files into dist/audio/ after a build. */
function copyAudioWorkletPlugin() {
  return {
    name: 'holoharp-copy-audio-worklet',
    apply: 'build' as const,
    closeBundle() {
      const outDir = resolve(projectRoot, 'dist/audio')
      mkdirSync(outDir, { recursive: true })
      for (const file of workletFiles) {
        copyFileSync(
          resolve(projectRoot, 'src/audio', file),
          resolve(outDir, file),
        )
      }
    },
  }
}

export default defineConfig({
  server: {
    host: '0.0.0.0',
  },
  plugins: [copyAudioWorkletPlugin()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
