/**
 * Render every scale note through the shared Karplus-Strong core to a stereo
 * 16-bit WAV file so the voice can be auditioned outside the browser.
 *
 * Usage: npm run render:wav [outputDir]   (default output directory: renders)
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NOTES } from '../src/audio/scale.ts'
import { AUDIO_CONFIG } from '../src/audio/audioConfig.ts'
import { renderVoiceStereo } from '../src/audio/karplus-core.js'

const SAMPLE_RATE = 44100
const OUTPUT_DIR = resolve(process.cwd(), process.argv[2] ?? 'renders')
const TAIL_FADE_SECONDS = 0.01

function writeWav(
  filePath: string,
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): void {
  const frames = left.length
  const channels = 2
  const bytesPerSample = 2
  const dataSize = frames * channels * bytesPerSample
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(channels, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * channels * bytesPerSample, 28)
  buffer.writeUInt16LE(channels * bytesPerSample, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataSize, 40)

  let offset = 44
  for (let i = 0; i < frames; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i] ?? 0))
    const r = Math.max(-1, Math.min(1, right[i] ?? 0))
    buffer.writeInt16LE(Math.round(l * 32767), offset)
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2)
    offset += 4
  }
  writeFileSync(filePath, buffer)
}

mkdirSync(OUTPUT_DIR, { recursive: true })

for (let i = 0; i < NOTES.length; i += 1) {
  const note = NOTES[i]!
  const rendered = renderVoiceStereo(note.freq, {
    sampleRate: SAMPLE_RATE,
    velocity: 0.9,
    brightness: 1.0,
    pan: 0,
    seed: 1000 + i,
    config: AUDIO_CONFIG,
  })

  const left = rendered.left
  const right = rendered.right
  const frames = left.length
  const fadeFrames = Math.min(
    frames,
    Math.max(1, Math.round(TAIL_FADE_SECONDS * SAMPLE_RATE)),
  )
  let peak = 0
  for (let k = 0; k < frames; k += 1) {
    let gain = 1
    if (k >= frames - fadeFrames) {
      gain = (frames - 1 - k) / fadeFrames
    }
    left[k] = (left[k] ?? 0) * gain
    right[k] = (right[k] ?? 0) * gain
    peak = Math.max(peak, Math.abs(left[k] ?? 0), Math.abs(right[k] ?? 0))
  }

  const filename = `${String(i).padStart(2, '0')}-${note.name}.wav`
  writeWav(resolve(OUTPUT_DIR, filename), left, right, SAMPLE_RATE)
  console.log(
    `${filename}  ${note.freq.toFixed(2)} Hz  T60=${rendered.params.t60Seconds.toFixed(2)} s  peak=${peak.toFixed(3)}`,
  )
}

console.log(`Wrote ${NOTES.length} WAV files to ${OUTPUT_DIR}`)
