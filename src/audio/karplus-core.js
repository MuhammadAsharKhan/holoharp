/**
 * Shared Karplus-Strong DSP core.
 *
 * Plain JavaScript so both the main thread (fallback buffers, WAV renderer,
 * tests) and the AudioWorkletProcessor can import the exact same code.
 * All tunables arrive through params/config objects built from
 * src/config/feel.ts.
 */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function makeRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function t60ForFrequency(frequencyHz, config) {
  const logSpan = Math.log2(config.t60C6Hz / config.t60C3Hz)
  const t = Math.log2(frequencyHz / config.t60C3Hz) / logSpan
  const raw = config.t60C3Seconds + (config.t60C6Seconds - config.t60C3Seconds) * t
  return clamp(raw, config.t60MinSeconds, config.t60MaxSeconds)
}

function frequencyToMidi(frequencyHz) {
  return 69 + 12 * Math.log2(Math.max(frequencyHz, 1e-9) / 440)
}

/** Linear interpolation of measured reference RMS across MIDI pitch. */
function referenceRmsForFrequency(frequencyHz, reference) {
  if (!reference || reference.length === 0) return 1
  const midi = frequencyToMidi(frequencyHz)
  if (midi <= reference[0].midi) return reference[0].rms
  const last = reference[reference.length - 1]
  if (midi >= last.midi) return last.rms
  for (let i = 0; i < reference.length - 1; i += 1) {
    const a = reference[i]
    const b = reference[i + 1]
    if (midi <= b.midi) {
      const t = (midi - a.midi) / (b.midi - a.midi)
      return a.rms + (b.rms - a.rms) * t
    }
  }
  return last.rms
}

/** Output gain that evens out per-note loudness across the frequency range. */
export function loudnessGainForFrequency(frequencyHz, config) {
  const referenceRms = referenceRmsForFrequency(
    frequencyHz,
    config.loudnessReference,
  )
  const rawGain =
    referenceRms > 1e-12 ? config.loudnessTargetRms / referenceRms : 1
  return clamp(rawGain, config.loudnessGainMin, config.loudnessGainMax)
}

export function brightnessToStrength(brightness, config) {
  const span = config.brightnessMax - config.brightnessMin
  if (span <= 0) return 0
  return clamp((brightness - config.brightnessMin) / span, 0, 1)
}

export function filterCoeffForBrightness(brightness, config) {
  const strength = brightnessToStrength(brightness, config)
  const s = config.filterSSoft + (config.filterSHard - config.filterSSoft) * strength
  return clamp(s, 0, 0.5)
}

/** Phase delay in samples of (1-s) + s*z^-1 at omega = 2*pi*f/sr. */
export function filterPhaseDelay(s, omega) {
  if (omega <= 1e-12) return s
  const numerator = s * Math.sin(omega)
  const denominator = 1 - s + s * Math.cos(omega)
  return Math.atan2(numerator, denominator) / omega
}

/** Magnitude of the loop filter at omega. */
export function filterMagnitude(s, omega) {
  const value = 1 - 2 * s * (1 - s) * (1 - Math.cos(omega))
  return Math.sqrt(Math.max(0, value))
}

/** Phase delay in samples of H(z) = (a + z^-1) / (1 + a*z^-1). */
export function allpassPhaseDelay(a, omega) {
  if (omega <= 1e-12) return (1 - a) / (1 + a)
  const phase = 2 * Math.atan2(a * Math.sin(omega), 1 + a * Math.cos(omega))
  return 1 - phase / omega
}

/** Solve for a in [0, 1] so the all-pass phase delay equals targetDelay (0..1). */
export function solveAllpassCoeff(targetDelay, omega) {
  if (targetDelay <= 0) return 1
  if (targetDelay >= 1) return 0
  let low = 0
  let high = 1
  for (let i = 0; i < 48; i += 1) {
    const mid = (low + high) / 2
    if (allpassPhaseDelay(mid, omega) > targetDelay) {
      low = mid
    } else {
      high = mid
    }
  }
  return (low + high) / 2
}

export function createVoiceParams(opts) {
  const config = opts.config
  const frequency = opts.frequency
  const sampleRate = opts.sampleRate
  const velocity = clamp(opts.velocity, 0, 4)
  const brightness = clamp(
    opts.brightness,
    config.brightnessMin,
    config.brightnessMax,
  )
  const strength = brightnessToStrength(brightness, config)
  const t60Seconds = t60ForFrequency(frequency, config)
  const filterS = filterCoeffForBrightness(brightness, config)
  const omega = (2 * Math.PI * frequency) / sampleRate
  const targetLoopGain = 10 ** (-3 / (frequency * t60Seconds))
  const loopGain = Math.min(
    config.loopGainMax,
    targetLoopGain / Math.max(1e-6, filterMagnitude(filterS, omega)),
  )

  const periodSamples = sampleRate / frequency
  const filterDelaySamples = filterPhaseDelay(filterS, omega)
  const withoutFilter = periodSamples - filterDelaySamples
  const delayLength = Math.max(2, Math.floor(withoutFilter))
  const residual = withoutFilter - delayLength
  const allpassCoeff =
    residual <= 1e-9 ? 1 : residual >= 1 - 1e-9 ? 0 : solveAllpassCoeff(residual, omega)
  const allpassDelaySamples = allpassPhaseDelay(allpassCoeff, omega)

  const pluckPosition =
    config.pluckPositionSoft +
    (config.pluckPositionHard - config.pluckPositionSoft) * strength
  const minPosition = Math.min(
    config.pluckPositionSoft,
    config.pluckPositionHard,
  )
  const maxPosition = Math.max(
    config.pluckPositionSoft,
    config.pluckPositionHard,
  )
  const minComb = Math.max(1, Math.ceil(minPosition * periodSamples))
  const maxComb = Math.max(minComb, Math.floor(maxPosition * periodSamples))
  const combDelaySamples = clamp(
    Math.round(pluckPosition * periodSamples),
    minComb,
    maxComb,
  )
  const cutoffRatio = config.excitationCutoffHardHz / config.excitationCutoffSoftHz
  const excitationCutoffHz =
    config.excitationCutoffSoftHz * cutoffRatio ** strength
  const seed =
    opts.seed === undefined
      ? Math.floor(Math.random() * 0xffffffff) >>> 0
      : opts.seed >>> 0

  return {
    frequency,
    sampleRate,
    velocity,
    brightness,
    t60Seconds,
    filterS,
    loopGain,
    targetLoopGain,
    delayLength,
    allpassCoeff,
    filterDelaySamples,
    allpassDelaySamples,
    pluckPosition,
    combDelaySamples,
    excitationCutoffHz,
    excitationRms: config.excitationRms,
    attackSamples: Math.max(1, Math.round(config.attackSeconds * sampleRate)),
    fadeSeconds: config.fadeSeconds,
    silenceRms: config.silenceRms,
    outputGain: loudnessGainForFrequency(frequency, config),
    seed,
    bodyPeaks: config.bodyPeaks,
  }
}

export function buildExcitation(params) {
  const length = params.delayLength
  const excitation = new Float32Array(length)
  if (length <= 0) return excitation

  const seed = (params.seed ^ 0x9e3779b9) >>> 0
  const rng = makeRng(seed)
  const cutoff = clamp(
    params.excitationCutoffHz,
    10,
    params.sampleRate * 0.49,
  )
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / params.sampleRate)
  const lp = new Float32Array(length)
  let state = 0
  for (let i = 0; i < length; i += 1) {
    const noise = rng() * 2 - 1
    state += alpha * (noise - state)
    lp[i] = state
  }

  const comb = Math.max(1, Math.min(length - 1, params.combDelaySamples))
  let mean = 0
  for (let i = 0; i < length; i += 1) {
    const value = lp[i] - (i >= comb ? lp[i - comb] : 0)
    excitation[i] = value
    mean += value
  }
  mean /= length
  let sumSquares = 0
  for (let i = 0; i < length; i += 1) {
    const value = excitation[i] - mean
    excitation[i] = value
    sumSquares += value * value
  }
  const rms = Math.sqrt(sumSquares / length)
  if (rms > 1e-12) {
    const scale = (params.excitationRms * params.velocity) / rms
    for (let i = 0; i < length; i += 1) {
      excitation[i] *= scale
    }
  }
  return excitation
}

export function panGains(pan) {
  const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4
  return { left: Math.cos(angle), right: Math.sin(angle) }
}

function peakingCoeffs(frequencyHz, q, gainDb, sampleRate) {
  const A = 10 ** (gainDb / 40)
  const w0 = (2 * Math.PI * frequencyHz) / sampleRate
  const cosW0 = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * Math.max(0.1, q))
  const a0 = 1 + alpha / A
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / A) / a0,
  }
}

function createBodyProcessor(sampleRate, peaks) {
  const sections = peaks.map((peak) => {
    const coeffs = peakingCoeffs(
      peak.frequencyHz,
      peak.q,
      peak.gainDb,
      sampleRate,
    )
    return { ...coeffs, x1: 0, x2: 0, y1: 0, y2: 0 }
  })
  return {
    process(input) {
      let value = input
      for (let i = 0; i < sections.length; i += 1) {
        const section = sections[i]
        const output =
          section.b0 * value +
          section.b1 * section.x1 +
          section.b2 * section.x2 -
          section.a1 * section.y1 -
          section.a2 * section.y2
        section.x2 = section.x1
        section.x1 = value
        section.y2 = section.y1
        section.y1 = output
        value = output
      }
      return value
    },
  }
}

export function bodyMagnitudeAt(frequencyHz, sampleRate, peaks) {
  let magnitude = 1
  const w = (2 * Math.PI * frequencyHz) / sampleRate
  const cosW = Math.cos(w)
  const sinW = Math.sin(w)
  const cos2W = Math.cos(2 * w)
  const sin2W = Math.sin(2 * w)
  for (const peak of peaks) {
    const c = peakingCoeffs(peak.frequencyHz, peak.q, peak.gainDb, sampleRate)
    const numRe = c.b0 + c.b1 * cosW + c.b2 * cos2W
    const numIm = -(c.b1 * sinW + c.b2 * sin2W)
    const denRe = 1 + c.a1 * cosW + c.a2 * cos2W
    const denIm = -(c.a1 * sinW + c.a2 * sin2W)
    magnitude *=
      Math.hypot(numRe, numIm) / Math.max(1e-12, Math.hypot(denRe, denIm))
  }
  return magnitude
}

export function generateReverbIR(sampleRate, opts) {
  const length = Math.max(1, Math.floor(opts.durationSeconds * sampleRate))
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const rngLeft = makeRng((opts.seed ^ 0x1234567) >>> 0)
  const rngRight = makeRng((opts.seed ^ 0x89abcdef) >>> 0)
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate
    const envelope = Math.exp(-t / opts.decayTauSeconds)
    left[i] = envelope * (rngLeft() * 2 - 1) * 0.5
    right[i] = envelope * (rngRight() * 2 - 1) * 0.5
  }
  for (const tap of opts.earlyTaps) {
    const index = Math.floor(tap.delaySeconds * sampleRate)
    if (index < 0 || index >= length) continue
    const envelope = Math.exp(
      -(index / sampleRate) / opts.decayTauSeconds,
    )
    const gains = panGains(tap.pan)
    left[index] += tap.gain * envelope * gains.left
    right[index] += tap.gain * envelope * gains.right
  }
  let peak = 0
  for (let i = 0; i < length; i += 1) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  }
  if (peak > 0) {
    const scale = opts.peak / peak
    for (let i = 0; i < length; i += 1) {
      left[i] *= scale
      right[i] *= scale
    }
  }
  return { left, right }
}

export class KarplusVoice {
  constructor(params) {
    this.params = params
    this.sampleRate = params.sampleRate
    this.filterS = params.filterS
    this.loopGain = params.loopGain
    this.allpassCoeff = params.allpassCoeff
    this.delayLength = params.delayLength
    this.delayLine = buildExcitation(params)
    this.pos = 0
    this.filterPrev = 0
    this.allpassXPrev = 0
    this.allpassYPrev = 0
    this.attackSamples = params.attackSamples
    this.attackPos = 0
    this.fadeTotal = 0
    this.fadeRemaining = 0
    this.active = true
    this.outputGain = params.outputGain
    this.body = createBodyProcessor(params.sampleRate, params.bodyPeaks)
  }

  startFade(seconds) {
    const samples = Math.max(0, Math.round(seconds * this.sampleRate))
    if (samples <= 0) {
      this.active = false
      return
    }
    if (this.fadeRemaining > 0) {
      if (samples >= this.fadeRemaining) return
      this.fadeTotal = samples
      this.fadeRemaining = samples
      return
    }
    this.fadeTotal = samples
    this.fadeRemaining = samples
  }

  processSample() {
    if (!this.active) return 0
    const line = this.delayLine
    const x = line[this.pos]
    const filtered =
      (1 - this.filterS) * x + this.filterS * this.filterPrev
    this.filterPrev = x
    const a = this.allpassCoeff
    const allpass =
      a * filtered + this.allpassXPrev - a * this.allpassYPrev
    this.allpassXPrev = filtered
    this.allpassYPrev = allpass
    line[this.pos] = allpass * this.loopGain
    this.pos += 1
    if (this.pos >= this.delayLength) this.pos = 0

    let output = x
    if (this.attackPos < this.attackSamples) {
      output *= this.attackPos / this.attackSamples
      this.attackPos += 1
    }
    let activeNow = true
    if (this.fadeRemaining > 0) {
      output *= (this.fadeRemaining - 1) / this.fadeTotal
      this.fadeRemaining -= 1
      if (this.fadeRemaining <= 0) activeNow = false
    }
    const shaped = this.body.process(output)
    if (!activeNow) this.active = false
    return shaped * this.outputGain
  }
}

function renderLength(frequency, sampleRate, durationSeconds, config) {
  const duration =
    durationSeconds !== undefined
      ? durationSeconds
      : t60ForFrequency(frequency, config) * 1.08 + 0.15
  return Math.max(0, Math.floor(duration * sampleRate))
}

export function renderVoiceMono(frequency, opts) {
  const seed =
    opts.seed === undefined
      ? Math.floor(Math.random() * 0xffffffff) >>> 0
      : opts.seed >>> 0
  const params = createVoiceParams({
    frequency,
    sampleRate: opts.sampleRate,
    velocity: opts.velocity,
    brightness: opts.brightness,
    config: opts.config,
    seed,
  })
  const voice = new KarplusVoice(params)
  const length = renderLength(
    frequency,
    opts.sampleRate,
    opts.durationSeconds,
    opts.config,
  )
  const buffer = new Float32Array(length)
  for (let i = 0; i < length; i += 1) {
    buffer[i] = voice.processSample()
    if (!voice.active) break
  }
  return buffer
}

export function renderVoiceStereo(frequency, opts) {
  const seed =
    opts.seed === undefined
      ? Math.floor(Math.random() * 0xffffffff) >>> 0
      : opts.seed >>> 0
  const params = createVoiceParams({
    frequency,
    sampleRate: opts.sampleRate,
    velocity: opts.velocity,
    brightness: opts.brightness,
    config: opts.config,
    seed,
  })
  const voice = new KarplusVoice(params)
  const length = renderLength(
    frequency,
    opts.sampleRate,
    opts.durationSeconds,
    opts.config,
  )
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const gains = panGains(opts.pan ?? 0)
  for (let i = 0; i < length; i += 1) {
    const sample = voice.processSample()
    left[i] = sample * gains.left
    right[i] = sample * gains.right
    if (!voice.active) break
  }
  return { left, right, params }
}
