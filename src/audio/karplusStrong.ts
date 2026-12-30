/**
 * Typed wrapper around the shared Karplus-Strong DSP core.
 *
 * The worklet, the AudioBuffer fallback, tests, and the WAV renderer all use
 * src/audio/karplus-core.js, so they produce the same voice.
 */

import { renderVoiceMono, renderVoiceStereo } from './karplus-core'
import type { BodyPeak, VoiceParams } from './karplus-core'
import { AUDIO_CONFIG } from './audioConfig'

export interface KarplusStrongOptions {
  sampleRate: number
  duration: number
  velocity: number
  brightness: number
  pan?: number
  seed?: number
}

/** Render a mono voice with the shared core (default configuration). */
export function renderKarplusStrong(
  frequency: number,
  opts: KarplusStrongOptions,
): Float32Array {
  return renderVoiceMono(frequency, {
    sampleRate: opts.sampleRate,
    durationSeconds: opts.duration,
    velocity: opts.velocity,
    brightness: opts.brightness,
    seed: opts.seed,
    config: AUDIO_CONFIG,
  })
}

/** Render a stereo voice with the shared core (default configuration). */
export function renderKarplusStrongStereo(
  frequency: number,
  opts: KarplusStrongOptions,
): { left: Float32Array; right: Float32Array; params: VoiceParams } {
  return renderVoiceStereo(frequency, {
    sampleRate: opts.sampleRate,
    durationSeconds: opts.duration,
    velocity: opts.velocity,
    brightness: opts.brightness,
    pan: opts.pan ?? 0,
    seed: opts.seed,
    config: AUDIO_CONFIG,
  })
}

export { AUDIO_CONFIG }
export type { BodyPeak, VoiceParams }
