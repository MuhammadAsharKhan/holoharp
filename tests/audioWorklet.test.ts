import { describe, expect, it, vi } from 'vitest'
import { NOTES } from '../src/audio/scale'
import { AUDIO_CONFIG } from '../src/audio/audioConfig'
import {
  KarplusVoice,
  createVoiceParams,
  panGains,
} from '../src/audio/karplus-core'

describe('AudioWorklet processor uses the shared DSP core', () => {
  it('renders the same samples as the core fallback', async () => {
    const registered = new Map<string, new () => { port: { onmessage: (event: { data: unknown }) => void; postMessage: (msg: unknown) => void }; process: (inputs: unknown, outputs: Float32Array[][]) => boolean }>()

    class FakeAudioWorkletProcessor {
      port = {
        onmessage: (_event: { data: unknown }) => {},
        postMessage: vi.fn(),
      }
    }
    ;(globalThis as unknown as { AudioWorkletProcessor: unknown }).AudioWorkletProcessor =
      FakeAudioWorkletProcessor
    ;(globalThis as unknown as { registerProcessor: (name: string, ctor: unknown) => void }).registerProcessor =
      (name: string, ctor: unknown) => {
        registered.set(name, ctor as never)
      }

    await import('../src/audio/karplus-processor.js')
    const Processor = registered.get('karplus-processor')
    expect(Processor).toBeDefined()
    if (!Processor) return

    const processor = new Processor()
    const note = NOTES[10]!
    const params = createVoiceParams({
      frequency: note.freq,
      sampleRate: 44100,
      velocity: 0.8,
      brightness: 1.0,
      config: AUDIO_CONFIG,
      seed: 777,
    })
    processor.port.onmessage({
      data: { type: 'noteOn', voiceId: 1, params, pan: 0.25 },
    })

    const left = new Float32Array(256)
    const right = new Float32Array(256)
    processor.process([], [[left, right]])

    const core = new KarplusVoice(params)
    const gains = panGains(0.25)
    for (let i = 0; i < left.length; i += 1) {
      const sample = core.processSample()
      expect(left[i]).toBeCloseTo(sample * gains.left, 6)
      expect(right[i]).toBeCloseTo(sample * gains.right, 6)
    }
  })
})
