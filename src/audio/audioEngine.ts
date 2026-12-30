/**
 * HoloHarp audio engine.
 *
 * Graph:
 *   voice nodes → dry gain → sum bus
 *   voice nodes → reverb send → stereo ConvolverNode → wet → sum bus
 *   sum bus → gentle limiter → master gain → destination / recorder tap
 *
 * Voices: shared Karplus-Strong core in AudioWorkletProcessor (preferred) or
 * an AudioBufferSourceNode rendered by the same core (fallback). Every voice
 * uses the same tuning, T60 decay, excitation, body resonance, pan, and fades.
 *
 * Voice management: fixed polyphony, oldest voice faded out on steal,
 * same-string retrigger fades the previous voice instead of stacking, and
 * mute fades all voices out over ~10 ms.
 */

import { NOTES, type NoteInfo } from './scale'
import { AUDIO_CONFIG } from './audioConfig'
import {
  createVoiceParams,
  generateReverbIR,
  renderVoiceStereo,
} from './karplus-core'
import type { VoiceParams } from './karplus-core'
import {
  AUDIO_CONTEXT_SAMPLE_RATE,
  AUDIO_DRY_GAIN,
  AUDIO_LIMITER_ATTACK_SECONDS,
  AUDIO_LIMITER_KNEE_DB,
  AUDIO_LIMITER_RATIO,
  AUDIO_LIMITER_RELEASE_SECONDS,
  AUDIO_LIMITER_THRESHOLD_DB,
  AUDIO_MASTER_GAIN,
  AUDIO_POLYPHONY,
  AUDIO_REVERB_DECAY_TAU_SECONDS,
  AUDIO_REVERB_DURATION_SECONDS,
  AUDIO_REVERB_EARLY_TAPS,
  AUDIO_REVERB_IR_PEAK,
  AUDIO_REVERB_SEED,
  AUDIO_REVERB_SEND,
  AUDIO_REVERB_WET,
  AUDIO_VOICE_FADE_SECONDS,
} from '../config/feel'

export interface PluckEvent {
  noteIndex: number
  velocity: number // 0..1
  brightness: number // 0.6..1.5
  pan: number // -1..1
  timestamp: number
}

interface NoteRequest {
  noteIndex: number
  velocity: number
  brightness: number
  pan: number
  stringId: string | undefined
  delaySeconds: number
}

type VoiceNode = AudioWorkletNode | AudioBufferSourceNode

interface ActiveVoice {
  id: number
  noteIndex: number
  stringId: string | undefined
  kind: 'worklet' | 'buffer'
  node: VoiceNode
  gain: GainNode | null
  fading: boolean
}

export class AudioEngine {
  private readonly audioContext: AudioContext
  private readonly sumBus: GainNode
  private readonly limiter: DynamicsCompressorNode
  private readonly masterGain: GainNode
  private readonly convolver: ConvolverNode
  private readonly reverbSend: GainNode
  private readonly reverbWet: GainNode
  private readonly dryGain: GainNode

  private readonly voices = new Map<number, ActiveVoice>()
  private notes: ReadonlyArray<NoteInfo> = NOTES
  private voiceCounter = 0
  private workletReady = false
  private workletAttempted = false
  private useWorklet = false
  private readyPromise: Promise<void> | null = null
  private pendingNotes: NoteRequest[] = []

  private muted = false
  private audioDestination: MediaStreamAudioDestinationNode | null = null

  constructor(sampleRateOverride?: number) {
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
      this.audioContext = new AudioContextCtor({
        sampleRate: sampleRateOverride ?? AUDIO_CONTEXT_SAMPLE_RATE,
        latencyHint: 'interactive',
      })
    } catch {
      try {
        this.audioContext = new AudioContextCtor({ latencyHint: 'interactive' })
      } catch {
        this.audioContext = new AudioContextCtor()
      }
    }
    const sr = this.audioContext.sampleRate

    // --- Build audio graph -----------------------------------------------
    this.dryGain = this.audioContext.createGain()
    this.dryGain.gain.value = AUDIO_DRY_GAIN

    this.reverbSend = this.audioContext.createGain()
    this.reverbSend.gain.value = AUDIO_REVERB_SEND

    this.convolver = this.audioContext.createConvolver()
    this.rebuildReverb()

    this.reverbWet = this.audioContext.createGain()
    this.reverbWet.gain.value = AUDIO_REVERB_WET

    this.sumBus = this.audioContext.createGain()
    this.sumBus.gain.value = 1.0

    // Gentle limiter: only peaks above the threshold are reduced.
    this.limiter = this.audioContext.createDynamicsCompressor()
    this.limiter.threshold.value = AUDIO_LIMITER_THRESHOLD_DB
    this.limiter.knee.value = AUDIO_LIMITER_KNEE_DB
    this.limiter.ratio.value = AUDIO_LIMITER_RATIO
    this.limiter.attack.value = AUDIO_LIMITER_ATTACK_SECONDS
    this.limiter.release.value = AUDIO_LIMITER_RELEASE_SECONDS

    this.masterGain = this.audioContext.createGain()
    this.masterGain.gain.value = AUDIO_MASTER_GAIN

    this.dryGain.connect(this.sumBus)
    this.reverbSend.connect(this.convolver)
    this.convolver.connect(this.reverbWet)
    this.reverbWet.connect(this.sumBus)
    this.sumBus.connect(this.limiter)
    this.limiter.connect(this.masterGain)
    this.masterGain.connect(this.audioContext.destination)
  }

  /** Whether the audio context is suspended (e.g. before first user gesture). */
  get isSuspended(): boolean {
    return this.audioContext.state === 'suspended'
  }

  /** Output latency reported by the AudioContext, in milliseconds. */
  get baseLatencyMs(): number {
    const value = this.audioContext.baseLatency
    return Number.isFinite(value) ? value * 1000 : 0
  }

  /** Device output latency reported by the AudioContext, in milliseconds. */
  get outputLatencyMs(): number {
    const value = this.audioContext.outputLatency
    return Number.isFinite(value) ? value * 1000 : 0
  }

  /** Rebuild the procedural reverb impulse from the current live values. */
  private rebuildReverb(): void {
    const sr = this.audioContext.sampleRate
    const ir = generateReverbIR(sr, {
      durationSeconds: AUDIO_REVERB_DURATION_SECONDS,
      decayTauSeconds: AUDIO_REVERB_DECAY_TAU_SECONDS,
      earlyTaps: AUDIO_REVERB_EARLY_TAPS,
      peak: AUDIO_REVERB_IR_PEAK,
      seed: AUDIO_REVERB_SEED,
    })
    const irBuffer = this.audioContext.createBuffer(2, ir.left.length, sr)
    irBuffer.copyToChannel(ir.left as Float32Array<ArrayBuffer>, 0)
    irBuffer.copyToChannel(ir.right as Float32Array<ArrayBuffer>, 1)
    this.convolver.buffer = irBuffer
  }

  /** Apply a changed live tunable to the running audio graph. */
  applyFeelChange(key: string): void {
    this.dryGain.gain.value = AUDIO_DRY_GAIN
    this.reverbSend.gain.value = AUDIO_REVERB_SEND
    this.reverbWet.gain.value = AUDIO_REVERB_WET
    this.masterGain.gain.value = AUDIO_MASTER_GAIN
    this.limiter.threshold.value = AUDIO_LIMITER_THRESHOLD_DB
    this.limiter.knee.value = AUDIO_LIMITER_KNEE_DB
    this.limiter.ratio.value = AUDIO_LIMITER_RATIO
    this.limiter.attack.value = AUDIO_LIMITER_ATTACK_SECONDS
    this.limiter.release.value = AUDIO_LIMITER_RELEASE_SECONDS
    if (key.startsWith('AUDIO_REVERB_')) this.rebuildReverb()
  }

  /** Whether audio is muted. */
  get isMuted(): boolean {
    return this.muted
  }

  /** Which voice path is active after resume completes. */
  get audioPath(): 'loading' | 'worklet' | 'fallback' {
    if (!this.workletReady) return 'loading'
    return this.useWorklet ? 'worklet' : 'fallback'
  }

  /**
   * Resume the context and load the worklet. Must be called from a user
   * gesture. A later call retries if an earlier resume failed.
   */
  resume(): Promise<void> {
    if (this.readyPromise) {
      return this.readyPromise.then(async () => {
        if (this.audioContext.state === 'suspended' || !this.workletReady) {
          return this.resumeFresh()
        }
      })
    }
    return this.resumeFresh()
  }

  private resumeFresh(): Promise<void> {
    const pending = this.prepare().catch((error: unknown) => {
      this.readyPromise = null
      throw error
    })
    this.readyPromise = pending
    return pending
  }

  private async prepare(): Promise<void> {
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume()
    }
    if (!this.workletAttempted) {
      await this.tryInitWorklet()
    }
    this.flushPending()
  }

  /** Load the AudioWorklet from a static asset URL; fall back on failure. */
  private async tryInitWorklet(): Promise<void> {
    this.workletAttempted = true
    const workletUrl = import.meta.env.DEV
      ? '/src/audio/karplus-processor.js'
      : '/audio/karplus-processor.js'
    try {
      await this.audioContext.audioWorklet.addModule(workletUrl)
      this.useWorklet = true
      console.log(`[HoloHarp] AudioWorklet ready: ${workletUrl}`)
    } catch (error) {
      this.useWorklet = false
      console.warn(
        '[HoloHarp] AudioWorklet failed; using shared-core buffer fallback',
        error,
      )
    }
    this.workletReady = true
  }

  private flushPending(): void {
    if (!this.workletReady || this.pendingNotes.length === 0) return
    if (this.audioContext.state !== 'running') return
    const queued = this.pendingNotes
    this.pendingNotes = []
    for (const request of queued) {
      if (!this.muted) this.startVoice(request)
    }
  }

  private activeVoiceCountInternal(): number {
    let count = 0
    for (const voice of this.voices.values()) {
      if (!voice.fading) count += 1
    }
    return count
  }

  /** Fade one voice out and mark it fading so it is cleaned up on voiceDone. */
  private fadeVoice(voice: ActiveVoice, fadeSeconds: number): void {
    if (voice.fading) return
    voice.fading = true
    if (voice.kind === 'worklet') {
      const node = voice.node as AudioWorkletNode
      try {
        node.port.postMessage({
          type: 'noteOff',
          voiceId: voice.id,
          fadeSeconds,
        })
      } catch {
        // Node already stopped — cleanup below still runs.
      }
      return
    }
    const source = voice.node as AudioBufferSourceNode
    const gain = voice.gain
    const now = this.audioContext.currentTime
    try {
      if (gain) {
        const param = gain.gain
        param.cancelScheduledValues(now)
        param.setValueAtTime(param.value, now)
        param.linearRampToValueAtTime(0, now + fadeSeconds)
      }
      source.stop(now + fadeSeconds + 0.002)
    } catch {
      // Already stopped — ignore.
    }
  }

  /** Fade the oldest active voice when the polyphony cap is reached. */
  private stealVoice(): void {
    if (this.activeVoiceCountInternal() < AUDIO_POLYPHONY) return
    for (const [, voice] of this.voices) {
      if (!voice.fading) {
        this.fadeVoice(voice, AUDIO_VOICE_FADE_SECONDS)
        return
      }
    }
  }

  /** Replace the note table used for subsequent plucks. */
  setNotes(notes: ReadonlyArray<NoteInfo>): void {
    this.notes = notes
  }

  /**
   * Play a plucked note.
   * @param noteIndex - Index into the current scale notes
   * @param velocity - Pluck velocity 0..1
   * @param brightness - Brightness 0.6..1.5
   * @param pan - Stereo pan -1 (left) to 1 (right)
   * @param stringId - Optional string id; re-plucking the same string damps
   *                   its previous voice instead of stacking a second voice.
   * @param delaySeconds - Optional delay in seconds before the voice starts
   *                        (used to stagger strummed strings by crossing time).
   */
  playNote(
    noteIndex: number,
    velocity: number,
    brightness: number,
    pan: number,
    stringId?: string,
    delaySeconds = 0,
  ): void {
    if (this.muted) return
    if (noteIndex < 0 || noteIndex >= this.notes.length) return

    const request: NoteRequest = {
      noteIndex,
      velocity,
      brightness,
      pan,
      stringId,
      delaySeconds: Math.max(0, Number.isFinite(delaySeconds) ? delaySeconds : 0),
    }

    if (!this.workletReady || this.audioContext.state !== 'running') {
      if (this.pendingNotes.length < AUDIO_POLYPHONY) {
        this.pendingNotes.push(request)
      }
      if (this.audioContext.state === 'suspended' || !this.readyPromise) {
        void this.resume().catch(() => {
          // Keep queued notes; the next user gesture retries resume.
        })
      }
      return
    }

    if (this.pendingNotes.length > 0) this.flushPending()
    this.startVoice(request)
  }

  private startVoice(request: NoteRequest): void {
    const note = this.notes[request.noteIndex]!
    const velocity = Math.max(0, Math.min(1, request.velocity))
    const brightness = Math.max(
      AUDIO_CONFIG.brightnessMin,
      Math.min(AUDIO_CONFIG.brightnessMax, request.brightness),
    )
    const pan = Math.max(-1, Math.min(1, request.pan))

    // Re-plucking the same string: damp its previous voice first.
    if (request.stringId !== undefined) {
      for (const voice of this.voices.values()) {
        if (voice.stringId === request.stringId && !voice.fading) {
          this.fadeVoice(voice, AUDIO_VOICE_FADE_SECONDS)
        }
      }
    }

    this.stealVoice()
    const voiceId = this.voiceCounter += 1

    if (this.useWorklet && this.workletReady) {
      this.startWorkletVoice(voiceId, request, note.freq, velocity, brightness, pan)
    } else {
      this.startBufferVoice(voiceId, request, note.freq, velocity, brightness, pan)
    }
  }

  private startWorkletVoice(
    voiceId: number,
    request: NoteRequest,
    frequency: number,
    velocity: number,
    brightness: number,
    pan: number,
  ): void {
    const params: VoiceParams = createVoiceParams({
      frequency,
      sampleRate: this.audioContext.sampleRate,
      velocity,
      brightness,
      config: AUDIO_CONFIG,
      seed: Math.floor(Math.random() * 0xffffffff) >>> 0,
    })
    const node = new AudioWorkletNode(this.audioContext, 'karplus-processor', {
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    node.connect(this.dryGain)
    node.connect(this.reverbSend)

    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; voiceId?: number } | undefined
      if (data?.type === 'voiceDone' && data.voiceId === voiceId) {
        const current = this.voices.get(voiceId)
        if (current?.node === node) this.voices.delete(voiceId)
        try {
          node.disconnect()
        } catch {
          // Already disconnected — ignore.
        }
      }
    }

    node.port.postMessage({
      type: 'noteOn',
      voiceId,
      params,
      pan,
      startTime: this.audioContext.currentTime + request.delaySeconds,
    })

    this.voices.set(voiceId, {
      id: voiceId,
      noteIndex: request.noteIndex,
      stringId: request.stringId,
      kind: 'worklet',
      node,
      gain: null,
      fading: false,
    })
  }

  private startBufferVoice(
    voiceId: number,
    request: NoteRequest,
    frequency: number,
    velocity: number,
    brightness: number,
    pan: number,
  ): void {
    const sr = this.audioContext.sampleRate
    const rendered = renderVoiceStereo(frequency, {
      sampleRate: sr,
      velocity,
      brightness,
      pan,
      seed: Math.floor(Math.random() * 0xffffffff) >>> 0,
      config: AUDIO_CONFIG,
    })
    const audioBuffer = this.audioContext.createBuffer(
      2,
      rendered.left.length,
      sr,
    )
    audioBuffer.copyToChannel(rendered.left as Float32Array<ArrayBuffer>, 0)
    audioBuffer.copyToChannel(rendered.right as Float32Array<ArrayBuffer>, 1)

    const source = this.audioContext.createBufferSource()
    source.buffer = audioBuffer
    const voiceGain = this.audioContext.createGain()
    voiceGain.gain.value = 1
    source.connect(voiceGain)
    voiceGain.connect(this.dryGain)
    voiceGain.connect(this.reverbSend)

    source.onended = () => {
      const current = this.voices.get(voiceId)
      if (current?.node === source) this.voices.delete(voiceId)
      try {
        source.disconnect()
        voiceGain.disconnect()
      } catch {
        // Already disconnected — ignore.
      }
    }

    this.voices.set(voiceId, {
      id: voiceId,
      noteIndex: request.noteIndex,
      stringId: request.stringId,
      kind: 'buffer',
      node: source,
      gain: voiceGain,
      fading: false,
    })
    source.start(this.audioContext.currentTime + request.delaySeconds)
  }

  /** Fade all voices out over the given time (used by mute). */
  private fadeAllVoices(fadeSeconds: number): void {
    for (const voice of this.voices.values()) {
      this.fadeVoice(voice, fadeSeconds)
    }
  }

  /** Stop and disconnect all voices immediately. */
  stopAllVoices(): void {
    for (const [, voice] of this.voices) {
      try {
        if (voice.kind === 'worklet') {
          const node = voice.node as AudioWorkletNode
          node.port.postMessage({ type: 'clear' })
          node.disconnect()
        } else {
          const source = voice.node as AudioBufferSourceNode
          source.stop()
          source.disconnect()
          voice.gain?.disconnect()
        }
      } catch {
        // Ignore errors on already-stopped nodes
      }
    }
    this.voices.clear()
    this.pendingNotes = []
  }

  /** Suspend the audio context (e.g. when leaving the instrument view). */
  async suspend(): Promise<void> {
    this.stopAllVoices()
    this.readyPromise = null
    if (this.audioContext.state === 'running') {
      await this.audioContext.suspend()
    }
  }

  /** Mute or unmute audio output. Muting fades voices out to avoid clicks. */
  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) {
      this.pendingNotes = []
      this.fadeAllVoices(AUDIO_VOICE_FADE_SECONDS)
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
  get audioDestinationStream(): MediaStream {
    if (!this.audioDestination) {
      this.audioDestination = this.audioContext.createMediaStreamDestination()
      this.masterGain.connect(this.audioDestination)
    }
    return this.audioDestination.stream
  }

  /** Get the number of currently active (non-fading) voices. */
  get activeVoiceCount(): number {
    return this.activeVoiceCountInternal()
  }

  /** Dispose of the audio engine and release resources. */
  dispose(): void {
    this.stopAllVoices()
    this.readyPromise = null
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
