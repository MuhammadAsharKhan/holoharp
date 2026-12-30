import {
  AUDIO_ATTACK_SECONDS,
  AUDIO_BODY_PEAKS,
  AUDIO_EXCITATION_CUTOFF_HARD_HZ,
  AUDIO_EXCITATION_CUTOFF_SOFT_HZ,
  AUDIO_EXCITATION_RMS,
  AUDIO_FILTER_S_HARD,
  AUDIO_FILTER_S_SOFT,
  AUDIO_LOOP_GAIN_MAX,
  AUDIO_LOUDNESS_GAIN_MAX,
  AUDIO_LOUDNESS_GAIN_MIN,
  AUDIO_LOUDNESS_REFERENCE_RMS,
  AUDIO_LOUDNESS_TARGET_RMS,
  AUDIO_PLUCK_POSITION_HARD,
  AUDIO_PLUCK_POSITION_SOFT,
  AUDIO_T60_C3_HZ,
  AUDIO_T60_C3_SECONDS,
  AUDIO_T60_C6_HZ,
  AUDIO_T60_C6_SECONDS,
  AUDIO_T60_MAX_SECONDS,
  AUDIO_T60_MIN_SECONDS,
  AUDIO_VOICE_FADE_SECONDS,
  AUDIO_VOICE_SILENCE_RMS,
  PLUCK_BRIGHTNESS_MAX,
  PLUCK_BRIGHTNESS_MIN,
} from '../config/feel.ts'
import type { AudioConfig } from './karplus-core'

/** Live getter view of feel.ts; each new voice reads the current values. */
export const AUDIO_CONFIG: AudioConfig = {
  get brightnessMin() {
    return PLUCK_BRIGHTNESS_MIN
  },
  get brightnessMax() {
    return PLUCK_BRIGHTNESS_MAX
  },
  get t60C3Hz() {
    return AUDIO_T60_C3_HZ
  },
  get t60C3Seconds() {
    return AUDIO_T60_C3_SECONDS
  },
  get t60C6Hz() {
    return AUDIO_T60_C6_HZ
  },
  get t60C6Seconds() {
    return AUDIO_T60_C6_SECONDS
  },
  get t60MinSeconds() {
    return AUDIO_T60_MIN_SECONDS
  },
  get t60MaxSeconds() {
    return AUDIO_T60_MAX_SECONDS
  },
  get filterSSoft() {
    return AUDIO_FILTER_S_SOFT
  },
  get filterSHard() {
    return AUDIO_FILTER_S_HARD
  },
  get loopGainMax() {
    return AUDIO_LOOP_GAIN_MAX
  },
  get excitationCutoffSoftHz() {
    return AUDIO_EXCITATION_CUTOFF_SOFT_HZ
  },
  get excitationCutoffHardHz() {
    return AUDIO_EXCITATION_CUTOFF_HARD_HZ
  },
  get excitationRms() {
    return AUDIO_EXCITATION_RMS
  },
  get pluckPositionSoft() {
    return AUDIO_PLUCK_POSITION_SOFT
  },
  get pluckPositionHard() {
    return AUDIO_PLUCK_POSITION_HARD
  },
  get bodyPeaks() {
    return AUDIO_BODY_PEAKS
  },
  get attackSeconds() {
    return AUDIO_ATTACK_SECONDS
  },
  get fadeSeconds() {
    return AUDIO_VOICE_FADE_SECONDS
  },
  get silenceRms() {
    return AUDIO_VOICE_SILENCE_RMS
  },
  get loudnessTargetRms() {
    return AUDIO_LOUDNESS_TARGET_RMS
  },
  get loudnessGainMin() {
    return AUDIO_LOUDNESS_GAIN_MIN
  },
  get loudnessGainMax() {
    return AUDIO_LOUDNESS_GAIN_MAX
  },
  get loudnessReference() {
    return AUDIO_LOUDNESS_REFERENCE_RMS
  },
}
