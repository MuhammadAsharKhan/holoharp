export interface BodyPeak {
  readonly frequencyHz: number
  readonly q: number
  readonly gainDb: number
}

export interface LoudnessReferencePoint {
  readonly midi: number
  readonly rms: number
}

export interface ReverbEarlyTap {
  readonly delaySeconds: number
  readonly gain: number
  readonly pan: number
}

export interface AudioConfig {
  readonly brightnessMin: number
  readonly brightnessMax: number
  readonly t60C3Hz: number
  readonly t60C3Seconds: number
  readonly t60C6Hz: number
  readonly t60C6Seconds: number
  readonly t60MinSeconds: number
  readonly t60MaxSeconds: number
  readonly filterSSoft: number
  readonly filterSHard: number
  readonly loopGainMax: number
  readonly excitationCutoffSoftHz: number
  readonly excitationCutoffHardHz: number
  readonly excitationRms: number
  readonly pluckPositionSoft: number
  readonly pluckPositionHard: number
  readonly bodyPeaks: ReadonlyArray<BodyPeak>
  readonly attackSeconds: number
  readonly fadeSeconds: number
  readonly silenceRms: number
  readonly loudnessTargetRms: number
  readonly loudnessGainMin: number
  readonly loudnessGainMax: number
  readonly loudnessReference: ReadonlyArray<LoudnessReferencePoint>
}

export interface VoiceDesignOptions {
  readonly frequency: number
  readonly sampleRate: number
  readonly velocity: number
  readonly brightness: number
  readonly config: AudioConfig
  readonly seed?: number | undefined
}

export interface VoiceParams {
  readonly frequency: number
  readonly sampleRate: number
  readonly velocity: number
  readonly brightness: number
  readonly t60Seconds: number
  readonly filterS: number
  readonly loopGain: number
  readonly targetLoopGain: number
  readonly delayLength: number
  readonly allpassCoeff: number
  readonly filterDelaySamples: number
  readonly allpassDelaySamples: number
  readonly pluckPosition: number
  readonly combDelaySamples: number
  readonly excitationCutoffHz: number
  readonly excitationRms: number
  readonly attackSamples: number
  readonly fadeSeconds: number
  readonly silenceRms: number
  readonly outputGain: number
  readonly seed: number
  readonly bodyPeaks: ReadonlyArray<BodyPeak>
}

export interface PanGains {
  readonly left: number
  readonly right: number
}

export interface ReverbIROptions {
  readonly durationSeconds: number
  readonly decayTauSeconds: number
  readonly earlyTaps: ReadonlyArray<ReverbEarlyTap>
  readonly peak: number
  readonly seed: number
}

export interface ReverbIR {
  readonly left: Float32Array
  readonly right: Float32Array
}

export interface RenderVoiceOptions {
  readonly sampleRate: number
  readonly durationSeconds?: number | undefined
  readonly velocity: number
  readonly brightness: number
  readonly pan?: number | undefined
  readonly seed?: number | undefined
  readonly config: AudioConfig
}

export interface RenderVoiceResult {
  readonly left: Float32Array
  readonly right: Float32Array
  readonly params: VoiceParams
}

export declare function t60ForFrequency(frequencyHz: number, config: AudioConfig): number
export declare function loudnessGainForFrequency(frequencyHz: number, config: AudioConfig): number
export declare function brightnessToStrength(brightness: number, config: AudioConfig): number
export declare function filterCoeffForBrightness(brightness: number, config: AudioConfig): number
export declare function filterPhaseDelay(s: number, omega: number): number
export declare function filterMagnitude(s: number, omega: number): number
export declare function allpassPhaseDelay(a: number, omega: number): number
export declare function solveAllpassCoeff(targetDelay: number, omega: number): number
export declare function createVoiceParams(opts: VoiceDesignOptions): VoiceParams
export declare function buildExcitation(params: VoiceParams): Float32Array
export declare function panGains(pan: number): PanGains
export declare function bodyMagnitudeAt(
  frequencyHz: number,
  sampleRate: number,
  peaks: ReadonlyArray<BodyPeak>,
): number
export declare function generateReverbIR(
  sampleRate: number,
  opts: ReverbIROptions,
): ReverbIR

export declare class KarplusVoice {
  constructor(params: VoiceParams)
  readonly params: VoiceParams
  active: boolean
  startFade(seconds: number): void
  processSample(): number
}

export declare function renderVoiceMono(
  frequency: number,
  opts: Omit<RenderVoiceOptions, 'pan'>,
): Float32Array

export declare function renderVoiceStereo(
  frequency: number,
  opts: RenderVoiceOptions,
): RenderVoiceResult
