/**
 * HoloHarp Phase 3 audio engine.
 *
 * Builds a Web Audio graph:
 *   voice bus → dry gain (0.8) → sum bus
 *   voice bus → reverb send (0.35) → ConvolverNode → wet (0.5) → sum bus
 *   sum bus → DynamicsCompressor (-24 dB threshold, 12 knee, 4 ratio,
 *                                3 ms attack, 250 ms release)
 *            → master gain (0.8) → destination
 *
 * Voice management: 16-voice polyphony with oldest-voice stealing.
 * Synthesis: AudioWorkletProcessor (preferred) with AudioBufferSourceNode
 * fallback (pre-rendered Karplus-Strong buffers for all 24 scale notes).
 *
 * Reverb: procedural exponentially-decaying noise impulse response (2.2 s).
 */

import { NOTES } from './scale'
import { renderKarplusStrong } from './karplusStrong'

const MAX_VOICES = 16
const SAMPLE_RATE = 44100
const REVERB_DURATION_SECONDS = 2.2
const REVERB_SEND = 0.35
const REVERB_WET = 0.5
const DRY_GAIN = 0.8
const MASTER_GAIN = 0.8

// Compressor settings
const COMPRESSOR_THRESHOLD = -24
const COMPRESSOR_KNEE = 12
const COMPRESSOR_RATIO = 4
const COMPRESSOR_ATTACK = 0.003
const COMPRESSOR_RELEASE = 0.25

export interface PluckEvent {
  noteIndex: number
  velocity: number // 0..1
  brightness: number // 0.6..1.5
  pan: number // -1..1
  timestamp: number
}

/**
 * Generate a procedural reverb impulse response: exponentially decaying
 * noise with an early-reflections cluster and a smooth tail.
 */
function generateReverbIR(
  sampleRate: number,
  durationSeconds: number,
): Float32Array {
  const numSamples = Math.floor(durationSeconds * sampleRate)
  const ir = new Float32Array(numSamples)

  // Exponential decay time constant (~0.4 s for a modest room)
  const decayTau = 0.4
  // Early reflections: first few discrete taps
  const earlyTaps = [
    { delay: 0.005, gain: 0.6 },
    { delay: 0.012, gain: 0.4 },
    { delay: 0.021, gain: 0.25 },
    { delay: 0.033, gain: 0.15 },
  ]

  const rng = () => Math.random() * 2 - 1

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate
    const envelope = Math.exp(-t / decayTau)

    let early = 0
    for (const tap of earlyTaps) {
      const tapIndex = Math.floor(tap.delay * sampleRate)
      if (i === tapIndex) {
        early += tap.gain * rng()
      }
    }

    // Late reverberation: decaying noise
    const late = envelope * rng() * 0.5

    // Combine: direct-ish early reflections + late tail, with overall envelope
    ir[i] = (early + late) * envelope
  }

  // Normalize IR peak to avoid clipping in the convolver
  let peak = 0
  for (let i = 0; i < numSamples; i += 1) {
    const abs = Math.abs(ir[i]!)
    if (abs > peak) peak = abs
  }
  if (peak > 0) {
    const scale = 0.5 / peak
    for (let i = 0; i < numSamples; i += 1) {
      ir[i]! *= scale
    }
  }

  return ir
}

export class AudioEngine {
  private readonly audioContext: AudioContext
  private readonly sumBus: GainNode
  private readonly compressor: DynamicsCompressorNode
  private readonly masterGain: GainNode
  private readonly convolver: ConvolverNode
  private readonly reverbSend: GainNode
  private readonly reverbWet: GainNode
  private readonly dryGain: GainNode

  // Voice management
  private readonly voices = new Map<
    number,
    { node: AudioBufferSourceNode | AudioWorkletNode; noteIndex: number }
  >()
  private voiceCounter = 0
  private workletReady = false
  private useWorklet = false

  // Pre-rendered buffers (fallback mode)
  private readonly noteBuffers = new Map<number, AudioBuffer>()

  // Mute state
  private muted = false

  constructor() {
    let AudioContextCtor: typeof AudioContext | undefined
    if (typeof window !== 'undefined') {
      AudioContextCtor =
        window.AudioContext ??
        ((window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext as typeof AudioContext | undefined)
    }
    if (!AudioContextCtor) {
      throw new Error('Web Audio API is not available in this browser')
    }

    try {
      this.audioContext = new AudioContextCtor({ sampleRate: SAMPLE_RATE })
    } catch {
      // Some browsers reject the sampleRate option — fall back to default.
      this.audioContext = new AudioContextCtor()
    }
    // Always render/schedule at the context's ACTUAL rate so pitch is correct
    // even when the requested rate was ignored.
    const sr = this.audioContext.sampleRate

    // --- Build audio graph -----------------------------------------------
    this.dryGain = this.audioContext.createGain()
    this.dryGain.gain.value = DRY_GAIN

    this.reverbSend = this.audioContext.createGain()
    this.reverbSend.gain.value = REVERB_SEND

    this.convolver = this.audioContext.createConvolver()
    const irData = generateReverbIR(sr, REVERB_DURATION_SECONDS) as Float32Array<ArrayBuffer>
    const irBuffer = this.audioContext.createBuffer(
      1,
      irData.length,
      sr,
    )
    irBuffer.copyToChannel(irData, 0)
    this.convolver.buffer = irBuffer

    this.reverbWet = this.audioContext.createGain()
    this.reverbWet.gain.value = REVERB_WET

    this.sumBus = this.audioContext.createGain()
    this.sumBus.gain.value = 1.0

    this.compressor = this.audioContext.createDynamicsCompressor()
    this.compressor.threshold.value = COMPRESSOR_THRESHOLD
    this.compressor.knee.value = COMPRESSOR_KNEE
    this.compressor.ratio.value = COMPRESSOR_RATIO
    this.compressor.attack.value = COMPRESSOR_ATTACK
    this.compressor.release.value = COMPRESSOR_RELEASE

    this.masterGain = this.audioContext.createGain()
    this.masterGain.gain.value = MASTER_GAIN

    // Wire: voice bus splits to dry and reverb paths
    // (voice nodes connect to dryGain and reverbSend individually on play)
    this.dryGain.connect(this.sumBus)
    this.reverbSend.connect(this.convolver)
    this.convolver.connect(this.reverbWet)
    this.reverbWet.connect(this.sumBus)
    this.sumBus.connect(this.compressor)
    this.compressor.connect(this.masterGain)
    this.masterGain.connect(this.audioContext.destination)

    // Pre-render buffers for all 24 notes (fallback mode)
    this.preRenderBuffers()
  }

  /** Whether the audio context is currently suspended (e.g. before first user gesture). */
  get isSuspended(): boolean {
    return this.audioContext.state === 'suspended'
  }

  /** Whether audio is muted. */
  get isMuted(): boolean {
    return this.muted
  }

  /** Resume the audio context (must be called from a user gesture). */
  async resume(): Promise<void> {
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume()
    }
    if (!this.useWorklet && !this.workletReady) {
      await this.tryInitWorklet()
    }
  }

  /** Try to initialize the AudioWorkletProcessor. Falls back silently if it fails. */
  private async tryInitWorklet(): Promise<void> {
    try {
      // Vite resolves import.meta.url and copies karplus-processor.js into the
      // dist/assets directory with a hashed name, so this works in both dev
      // and production builds.
      const workletUrl = new URL('./karplus-processor.js', import.meta.url).href
      await this.audioContext.audioWorklet.addModule(workletUrl)
      this.useWorklet = true
      this.workletReady = true
    } catch {
      this.useWorklet = false
      this.workletReady = true
    }
  }

  /** Pre-render Karplus-Strong buffers for every scale note (fallback mode). */
  private preRenderBuffers(): void {
    const duration = 2.0 // seconds per note buffer
    const sr = this.audioContext.sampleRate
    for (let i = 0; i < NOTES.length; i += 1) {
      const note = NOTES[i]!
      const buffer = renderKarplusStrong(note.freq, {
        sampleRate: sr,
        duration,
        velocity: 1.0,
        brightness: 1.0,
      })
      const audioBuffer = this.audioContext.createBuffer(
        1,
        buffer.length,
        sr,
      )
      audioBuffer.copyToChannel(buffer as Float32Array<ArrayBuffer>, 0)
      this.noteBuffers.set(i, audioBuffer)
    }
  }

  /** Steal the oldest voice if we're at capacity. */
  private stealVoice(): void {
    if (this.voices.size < MAX_VOICES) return
    const oldestEntry = this.voices.keys().next()
    const oldestId = oldestEntry.value
    if (oldestId === undefined) return
    const oldest = this.voices.get(oldestId)
    if (oldest) {
      if ('stop' in oldest.node) {
        oldest.node.stop()
      } else if (oldest.node instanceof AudioWorkletNode) {
        oldest.node.port.postMessage({ type: 'noteOff', voiceId: oldestId })
      }
      oldest.node.disconnect()
      this.voices.delete(oldestId)
    }
  }

  /**
   * Play a plucked note.
   * @param noteIndex - Index into NOTES (0..23)
   * @param velocity - Pluck velocity 0..1
   * @param brightness - Brightness 0.6..1.5
   * @param pan - Stereo pan -1 (left) to 1 (right)
   */
  playNote(noteIndex: number, velocity: number, brightness: number, pan: number): void {
    if (this.muted) return
    if (noteIndex < 0 || noteIndex >= NOTES.length) return

    const now = this.audioContext.currentTime
    const note = NOTES[noteIndex]!

    // Clamp velocity and brightness
    const vel = Math.max(0, Math.min(1, velocity))
    const bri = Math.max(0.6, Math.min(1.5, brightness))
    const p = Math.max(-1, Math.min(1, pan))

    // Steal oldest voice if at capacity
    this.stealVoice()

    const voiceId = this.voiceCounter += 1

    if (this.useWorklet && this.workletReady) {
      // --- AudioWorkletProcessor path -------------------------------------
      const workletNode = new AudioWorkletNode(
        this.audioContext,
        'karplus-processor',
        { numberOfOutputs: 1, outputChannelCount: [2] },
      )

      // Connect worklet → dry gain → sum bus
      workletNode.connect(this.dryGain)
      // Connect worklet → reverb send → convolver → wet → sum bus
      workletNode.connect(this.reverbSend)

      // Send note-on message to the processor
      workletNode.port.postMessage({
        type: 'noteOn',
        voiceId,
        frequency: note.freq,
        velocity: vel,
        brightness: bri,
        pan: p,
      })

      // The processor reports when its voice decays below audibility — drop
      // the node from the voice map so activeVoiceCount stays accurate and
      // dead nodes don't accumulate until voice-stealing.
      workletNode.port.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; voiceId?: number } | undefined
        if (data?.type === 'voiceDone' && data.voiceId === voiceId) {
          this.voices.delete(voiceId)
          try {
            workletNode.disconnect()
          } catch {
            // Already disconnected — ignore.
          }
        }
      }

      this.voices.set(voiceId, { node: workletNode, noteIndex })
    } else {
      // --- AudioBufferSourceNode fallback path ----------------------------
      const buffer = this.noteBuffers.get(noteIndex)
      if (!buffer) return

      const source = this.audioContext.createBufferSource()
      source.buffer = buffer

      // Per-voice gain so pluck velocity is audible (buffers render at full
      // velocity; sqrt gives a natural loudness curve).
      const voiceGain = this.audioContext.createGain()
      voiceGain.gain.value = Math.sqrt(Math.max(0.05, vel))

      // Connect source -> voice gain -> dry gain -> sum bus
      source.connect(voiceGain)
      voiceGain.connect(this.dryGain)
      // Connect source -> voice gain -> reverb send -> convolver -> wet -> sum bus
      voiceGain.connect(this.reverbSend)

      source.start(now)

      this.voices.set(voiceId, { node: source, noteIndex })

      // Clean up when buffer finishes
      source.onended = () => {
        this.voices.delete(voiceId)
      }
    }
  }

  /** Stop all voices immediately. */
  stopAllVoices(): void {
    let sentClear = false
    for (const [voiceId, voice] of this.voices) {
      try {
        if ('stop' in voice.node) {
          voice.node.stop()
        } else if (voice.node instanceof AudioWorkletNode) {
          voice.node.port.postMessage({ type: 'noteOff', voiceId })
          if (!sentClear) {
            voice.node.port.postMessage({ type: 'clear' })
            sentClear = true
          }
        }
      } catch {
        // Ignore errors on already-stopped nodes
      }
      voice.node.disconnect()
    }
    this.voices.clear()
  }

  /** Suspend the audio context (e.g. when leaving the instrument view). */
  async suspend(): Promise<void> {
    this.stopAllVoices()
    if (this.audioContext.state === 'running') {
      await this.audioContext.suspend()
    }
  }

  /** Mute or unmute audio output. */
  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) {
      this.stopAllVoices()
    }
  }

  /** Set master gain (0..1). */
  setMasterGain(gain: number): void {
    this.masterGain.gain.value = Math.max(0, Math.min(1, gain))
  }

  /** Set reverb send gain (0..1). */
  setReverbSend(value: number): void {
    this.reverbSend.gain.value = Math.max(0, Math.min(1, value))
  }

  /** Create/return a MediaStreamAudioDestinationNode for recording. */
  private audioDestination: MediaStreamAudioDestinationNode | null = null
  get audioDestinationStream(): MediaStream {
    if (!this.audioDestination) {
      this.audioDestination = this.audioContext.createMediaStreamDestination()
      this.masterGain.connect(this.audioDestination)
    }
    return this.audioDestination.stream
  }

  /** Get the number of currently active voices. */
  get activeVoiceCount(): number {
    return this.voices.size
  }

  /** Dispose of the audio engine and release resources. */
  dispose(): void {
    this.stopAllVoices()
    if (this.audioContext.state !== 'closed') {
      this.audioContext.close()
    }
  }
}

/** Singleton audio engine instance (lazily initialized). */
let engineInstance: AudioEngine | null = null

export function getAudioEngine(): AudioEngine {
  if (!engineInstance) {
    engineInstance = new AudioEngine()
  }
  return engineInstance
}
