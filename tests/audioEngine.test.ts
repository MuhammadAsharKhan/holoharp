import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIO_POLYPHONY,
  AUDIO_VOICE_FADE_SECONDS,
} from '../src/config/feel'
import { NOTES } from '../src/audio/scale'

class FakeParam {
  value = 0
  cancelScheduledValues = vi.fn()
  setValueAtTime = vi.fn()
  linearRampToValueAtTime = vi.fn()
}

class FakeNode {
  connect = vi.fn()
  disconnect = vi.fn()
}

class FakeGainNode extends FakeNode {
  gain = new FakeParam()
}

class FakeConvolverNode extends FakeNode {
  buffer: unknown = null
}

class FakeCompressorNode extends FakeNode {
  threshold = new FakeParam()
  knee = new FakeParam()
  ratio = new FakeParam()
  attack = new FakeParam()
  release = new FakeParam()
}

class FakeBufferSource extends FakeNode {
  buffer: unknown = null
  onended: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn()
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: 'suspended' | 'running' | 'closed' = 'suspended'
  sampleRate = 44100
  currentTime = 0
  destination = new FakeNode()
  audioWorklet = { addModule: vi.fn(async () => {}) }
  bufferSources: FakeBufferSource[] = []
  buffers: Array<{ channels: number; length: number }> = []
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  suspend = vi.fn(async () => {
    this.state = 'suspended'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  createGain() {
    return new FakeGainNode()
  }
  createConvolver() {
    return new FakeConvolverNode()
  }
  createDynamicsCompressor() {
    return new FakeCompressorNode()
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    this.buffers.push({ channels, length })
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      copyToChannel: vi.fn(),
    }
  }
  createBufferSource() {
    const source = new FakeBufferSource()
    this.bufferSources.push(source)
    return source
  }
  createMediaStreamDestination() {
    return { stream: {} }
  }
}

class FakeWorkletNode extends FakeNode {
  static instances: FakeWorkletNode[] = []
  port = {
    postMessage: vi.fn(),
    onmessage: null as ((event: MessageEvent) => void) | null,
  }

  constructor() {
    super()
    FakeWorkletNode.instances.push(this)
  }
}

async function importEngine() {
  return import('../src/audio/audioEngine')
}

describe('AudioEngine voice lifecycle', () => {
  beforeAll(() => {
    vi.stubGlobal('window', { AudioContext: FakeAudioContext })
    vi.stubGlobal('AudioWorkletNode', FakeWorkletNode)
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    FakeAudioContext.instances = []
    FakeWorkletNode.instances = []
  })

  it('queues the first note and sends it through the worklet after resume', async () => {
    const { AudioEngine } = await importEngine()
    const engine = new AudioEngine(44100)
    expect(engine.audioPath).toBe('loading')

    engine.playNote(0, 0.9, 1.0, 0, 's1')
    expect(FakeWorkletNode.instances.length).toBe(0)

    await engine.resume()
    expect(engine.audioPath).toBe('worklet')
    expect(FakeAudioContext.instances[0]!.audioWorklet.addModule).toHaveBeenCalledTimes(1)
    expect(
      (FakeAudioContext.instances[0]!.audioWorklet.addModule as ReturnType<typeof vi.fn>).mock
        .calls[0]?.[0],
    ).toMatch(/karplus-processor\.js$/)
    expect(FakeWorkletNode.instances.length).toBe(1)
    expect(FakeAudioContext.instances[0]!.bufferSources.length).toBe(0)
    expect(engine.activeVoiceCount).toBe(1)
    expect(
      FakeWorkletNode.instances[0]!.port.postMessage.mock.calls[0]?.[0],
    ).toMatchObject({ type: 'noteOn', voiceId: 1 })
  })

  it('re-plucking a string fades its previous voice instead of stacking', async () => {
    const { AudioEngine } = await importEngine()
    const engine = new AudioEngine(44100)
    await engine.resume()
    engine.playNote(0, 1, 1, 0, 's1')
    engine.playNote(2, 1, 1, -0.4, 's1')

    expect(FakeWorkletNode.instances.length).toBe(2)
    const firstMessages = FakeWorkletNode.instances[0]!.port.postMessage.mock.calls.map(
      (call) => call[0] as { type?: string; fadeSeconds?: number },
    )
    expect(firstMessages.some((m) => m.type === 'noteOn')).toBe(true)
    expect(
      firstMessages.some(
        (m) =>
          m.type === 'noteOff' && m.fadeSeconds === AUDIO_VOICE_FADE_SECONDS,
      ),
    ).toBe(true)
    expect(engine.activeVoiceCount).toBe(1)
  })

  it('mute fades all active voices and blocks new notes', async () => {
    const { AudioEngine } = await importEngine()
    const engine = new AudioEngine(44100)
    await engine.resume()
    engine.playNote(0, 1, 1, 0, 's1')
    engine.playNote(1, 1, 1, 0, 's2')
    engine.setMuted(true)

    for (const node of FakeWorkletNode.instances) {
      const messages = node.port.postMessage.mock.calls.map(
        (call) => call[0] as { type?: string; fadeSeconds?: number },
      )
      expect(
        messages.some(
          (m) =>
            m.type === 'noteOff' && m.fadeSeconds === AUDIO_VOICE_FADE_SECONDS,
        ),
      ).toBe(true)
    }
    expect(engine.activeVoiceCount).toBe(0)
    engine.playNote(2, 1, 1, 0, 's3')
    expect(FakeWorkletNode.instances.length).toBe(2)
  })

  it('steals the oldest voice with a fade once polyphony is full', async () => {
    const { AudioEngine } = await importEngine()
    const engine = new AudioEngine(44100)
    await engine.resume()
    for (let i = 0; i < AUDIO_POLYPHONY; i += 1) {
      engine.playNote(i % NOTES.length, 1, 1, 0, `s${i}`)
    }
    expect(engine.activeVoiceCount).toBe(AUDIO_POLYPHONY)
    engine.playNote(3, 1, 1, 0, 'extra')

    expect(FakeWorkletNode.instances.length).toBe(AUDIO_POLYPHONY + 1)
    const firstMessages = FakeWorkletNode.instances[0]!.port.postMessage.mock.calls.map(
      (call) => call[0] as { type?: string; fadeSeconds?: number },
    )
    expect(
      firstMessages.some(
        (m) =>
          m.type === 'noteOff' && m.fadeSeconds === AUDIO_VOICE_FADE_SECONDS,
      ),
    ).toBe(true)
    expect(engine.activeVoiceCount).toBe(AUDIO_POLYPHONY)
  })

  it('falls back to the shared core stereo buffer when the worklet fails', async () => {
    const { AudioEngine } = await importEngine()
    const engine = new AudioEngine(44100)
    FakeAudioContext.instances[0]!.audioWorklet.addModule.mockRejectedValueOnce(
      new Error('worklet blocked'),
    )
    await engine.resume()
    expect(engine.audioPath).toBe('fallback')

    engine.playNote(12, 0.9, 1.0, 0, 's1')
    const context = FakeAudioContext.instances[0]!
    expect(FakeWorkletNode.instances.length).toBe(0)
    expect(context.buffers.length).toBeGreaterThanOrEqual(2)
    const voiceBuffer = context.buffers[context.buffers.length - 1]!
    expect(voiceBuffer.channels).toBe(2)
    expect(context.bufferSources.length).toBe(1)
    expect(context.bufferSources[0]!.buffer).not.toBeNull()
    expect(context.bufferSources[0]!.start).toHaveBeenCalledTimes(1)
    expect(engine.activeVoiceCount).toBe(1)

    engine.setMuted(true)
    expect(
      context.bufferSources[0]!.stop as ReturnType<typeof vi.fn>,
    ).toHaveBeenCalled()
  })
})
