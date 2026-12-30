import { describe, expect, it } from 'vitest'
import { NOTES, midiToFrequency } from '../src/audio/scale'
import { AUDIO_CONFIG } from '../src/audio/audioConfig'
import {
  AUDIO_REVERB_DECAY_TAU_SECONDS,
  AUDIO_REVERB_DURATION_SECONDS,
  AUDIO_REVERB_EARLY_TAPS,
  AUDIO_REVERB_IR_PEAK,
  AUDIO_REVERB_SEED,
} from '../src/config/feel'
import {
  KarplusVoice,
  bodyMagnitudeAt,
  buildExcitation,
  createVoiceParams,
  filterMagnitude,
  generateReverbIR,
  panGains,
  renderVoiceMono,
} from '../src/audio/karplus-core'

const SAMPLE_RATE = 44100

function cents(f1: number, f2: number): number {
  return 1200 * Math.log2(f1 / f2)
}

function rmsWindow(
  buffer: Float32Array,
  sampleRate: number,
  startSeconds: number,
  endSeconds: number,
): number {
  const start = Math.floor(startSeconds * sampleRate)
  const end = Math.min(buffer.length, Math.floor(endSeconds * sampleRate))
  let sumSquares = 0
  let count = 0
  for (let i = start; i < end; i += 1) {
    const value = buffer[i] ?? 0
    sumSquares += value * value
    count += 1
  }
  return count > 0 ? Math.sqrt(sumSquares / count) : 0
}

function peak(buffer: Float32Array): number {
  let max = 0
  for (let i = 0; i < buffer.length; i += 1) {
    const abs = Math.abs(buffer[i] ?? 0)
    if (abs > max) max = abs
  }
  return max
}

/** Estimate fundamental frequency with autocorrelation + parabolic peak interpolation. */
function estimateFrequency(
  buffer: Float32Array,
  sampleRate: number,
  expected: number,
): number {
  const start = Math.floor(0.2 * sampleRate)
  const segLen = Math.min(buffer.length - start, Math.floor(0.45 * sampleRate))
  const minLag = Math.max(2, Math.floor(sampleRate / (expected * 1.03)))
  const maxLag = Math.min(segLen - 3, Math.ceil(sampleRate / (expected * 0.97)))
  let mean = 0
  for (let i = 0; i < segLen; i += 1) mean += buffer[start + i] ?? 0
  mean /= segLen
  const corr = new Float64Array(maxLag + 2)
  for (let lag = Math.max(1, minLag - 1); lag <= maxLag + 1; lag += 1) {
    let sum = 0
    const n = segLen - lag
    for (let i = 0; i < n; i += 1) {
      sum +=
        ((buffer[start + i] ?? 0) - mean) *
        ((buffer[start + i + lag] ?? 0) - mean)
    }
    corr[lag] = sum / Math.max(1, n)
  }
  let best = minLag
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    if ((corr[lag] ?? -Infinity) > (corr[best] ?? -Infinity)) best = lag
  }
  const y0 = corr[best - 1] ?? 0
  const y1 = corr[best] ?? 0
  const y2 = corr[best + 1] ?? 0
  const denom = y0 - 2 * y1 + y2
  const delta = denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0
  return sampleRate / (best + delta)
}

/** Fundamental magnitude over a window using Hann-windowed quadrature projection. */
function amplitudeAtFrequency(
  buffer: Float32Array,
  sampleRate: number,
  frequency: number,
  startSeconds: number,
  durationSeconds: number,
): number {
  const start = Math.floor(startSeconds * sampleRate)
  const length = Math.floor(durationSeconds * sampleRate)
  let re = 0
  let im = 0
  let weightSum = 0
  for (let i = 0; i < length && start + i < buffer.length; i += 1) {
    const weight =
      0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, length - 1)))
    const sample = (buffer[start + i] ?? 0) * weight
    const angle = (2 * Math.PI * frequency * i) / sampleRate
    re += sample * Math.cos(angle)
    im += sample * Math.sin(angle)
    weightSum += weight
  }
  return weightSum > 0 ? (2 * Math.hypot(re, im)) / weightSum : 0
}

function measureT60(
  buffer: Float32Array,
  sampleRate: number,
  frequency: number,
  t1: number,
  t2: number,
  windowSeconds: number,
): number {
  const a1 = amplitudeAtFrequency(buffer, sampleRate, frequency, t1, windowSeconds)
  const a2 = amplitudeAtFrequency(buffer, sampleRate, frequency, t2, windowSeconds)
  const dropDb = 20 * Math.log10(a1 / a2)
  return (60 * (t2 - t1)) / dropDb
}

/** Simple iterative FFT for real input. Returns magnitude spectrum. */
function fftMagnitude(samples: Float32Array): Float32Array {
  const N = samples.length
  const re = new Float32Array(N)
  const im = new Float32Array(N)
  for (let i = 0; i < N; i += 1) re[i] = samples[i] ?? 0

  let j = 0
  for (let i = 0; i < N; i += 1) {
    if (i < j) {
      const t = re[i] ?? 0
      re[i] = re[j] ?? 0
      re[j] = t
      const u = im[i] ?? 0
      im[i] = im[j] ?? 0
      im[j] = u
    }
    let m = N >> 1
    while (m >= 1 && j >= m) {
      j -= m
      m >>= 1
    }
    j += m
  }

  for (let len = 2; len <= N; len <<= 1) {
    const angleStep = (-2 * Math.PI) / len
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k += 1) {
        const angle = angleStep * k
        const wre = Math.cos(angle)
        const wim = Math.sin(angle)
        const idx = i + k + len / 2
        const ure = (re[idx] ?? 0) * wre - (im[idx] ?? 0) * wim
        const uim = (re[idx] ?? 0) * wim + (im[idx] ?? 0) * wre
        re[idx] = (re[i + k] ?? 0) - ure
        im[idx] = (im[i + k] ?? 0) - uim
        re[i + k] = (re[i + k] ?? 0) + ure
        im[i + k] = (im[i + k] ?? 0) + uim
      }
    }
  }

  const mag = new Float32Array(N / 2 + 1)
  for (let k = 0; k <= N / 2; k += 1) {
    mag[k] = Math.hypot(re[k] ?? 0, im[k] ?? 0)
  }
  return mag
}

function spectralCentroid(buffer: Float32Array, sampleRate: number): number {
  const fftSize = 1024
  const windowed = new Float32Array(fftSize)
  for (let i = 0; i < fftSize; i += 1) {
    windowed[i] =
      (buffer[i] ?? 0) *
      0.5 *
      (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)))
  }
  const mag = fftMagnitude(windowed)
  let weighted = 0
  let total = 0
  for (let k = 1; k <= fftSize / 2; k += 1) {
    const m = mag[k] ?? 0
    weighted += ((k * sampleRate) / fftSize) * m
    total += m
  }
  return total > 0 ? weighted / total : 0
}

function hfEnergyRatio(buffer: Float32Array, sampleRate: number): number {
  const fftSize = 1024
  const windowed = new Float32Array(fftSize)
  for (let i = 0; i < fftSize; i += 1) {
    windowed[i] =
      (buffer[i] ?? 0) *
      0.5 *
      (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)))
  }
  const mag = fftMagnitude(windowed)
  let low = 0
  let high = 0
  for (let k = 1; k <= fftSize / 2; k += 1) {
    const freq = (k * sampleRate) / fftSize
    const energy = (mag[k] ?? 0) ** 2
    if (freq < sampleRate / 4) low += energy
    else high += energy
  }
  return low + high > 0 ? high / (low + high) : 0
}

describe('Karplus-Strong voice (shared core)', () => {
  it('renders all notes finite and below clipping', () => {
    for (let i = 0; i < NOTES.length; i += 1) {
      const note = NOTES[i]!
      const buffer = renderVoiceMono(note.freq, {
        sampleRate: SAMPLE_RATE,
        durationSeconds: 1.0,
        velocity: 1.0,
        brightness: 1.0,
        seed: 100 + i,
        config: AUDIO_CONFIG,
      })
      expect(buffer.length).toBeGreaterThan(0)
      for (let j = 0; j < buffer.length; j += 97) {
        expect(Number.isFinite(buffer[j]!)).toBe(true)
      }
      expect(peak(buffer)).toBeLessThanOrEqual(1.0)
    }
  })

  it('evens average loudness across every semitone from C3 to C6 within 1.5 dB', () => {
    const target = AUDIO_CONFIG.loudnessTargetRms
    for (let midi = 48; midi <= 84; midi += 1) {
      let rmsSum = 0
      const seedCount = 16
      for (let seed = 1; seed <= seedCount; seed += 1) {
        const buffer = renderVoiceMono(midiToFrequency(midi), {
          sampleRate: SAMPLE_RATE,
          durationSeconds: 0.3,
          velocity: 1,
          brightness: 1,
          seed: seed * 7919 + midi,
          config: AUDIO_CONFIG,
        })
        rmsSum += rmsWindow(buffer, SAMPLE_RATE, 0.05, 0.25)
      }
      const meanRms = rmsSum / seedCount
      const deviationDb = 20 * Math.log10(meanRms / target)
      expect(Math.abs(deviationDb)).toBeLessThan(1.5)
    }
  }, 30000)

  it('tunes every note within 5 cents', () => {
    for (let i = 0; i < NOTES.length; i += 1) {
      const note = NOTES[i]!
      const buffer = renderVoiceMono(note.freq, {
        sampleRate: SAMPLE_RATE,
        durationSeconds: 1.2,
        velocity: 0.9,
        brightness: 1.0,
        seed: 200 + i,
        config: AUDIO_CONFIG,
      })
      const estimated = estimateFrequency(buffer, SAMPLE_RATE, note.freq)
      expect(Math.abs(cents(estimated, note.freq))).toBeLessThan(5)
    }
  })

  it('decays with T60 about 3.5 s at C3 and 1.2 s at C6', () => {
    const c3 = NOTES.find((note) => note.name === 'C3')!
    const c6 = NOTES.find((note) => note.name === 'C6')!
    const bufC3 = renderVoiceMono(c3.freq, {
      sampleRate: SAMPLE_RATE,
      durationSeconds: 3.2,
      velocity: 1.0,
      brightness: 1.0,
      seed: 42,
      config: AUDIO_CONFIG,
    })
    const bufC6 = renderVoiceMono(c6.freq, {
      sampleRate: SAMPLE_RATE,
      durationSeconds: 2.0,
      velocity: 1.0,
      brightness: 1.0,
      seed: 42,
      config: AUDIO_CONFIG,
    })
    const t60C3 = measureT60(bufC3, SAMPLE_RATE, c3.freq, 0.2, 1.0, 0.2)
    const t60C6 = measureT60(bufC6, SAMPLE_RATE, c6.freq, 0.1, 0.7, 0.15)
    expect(t60C3).toBeGreaterThan(3.1)
    expect(t60C3).toBeLessThan(3.9)
    expect(t60C6).toBeGreaterThan(1.05)
    expect(t60C6).toBeLessThan(1.35)

    let previous = Infinity
    for (const note of NOTES) {
      const params = createVoiceParams({
        frequency: note.freq,
        sampleRate: SAMPLE_RATE,
        velocity: 1,
        brightness: 1,
        config: AUDIO_CONFIG,
        seed: 1,
      })
      expect(params.t60Seconds).toBeLessThanOrEqual(previous + 1e-9)
      expect(params.t60Seconds).toBeGreaterThanOrEqual(AUDIO_CONFIG.t60MinSeconds)
      previous = params.t60Seconds
    }
  })

  it('keeps filter s in [0, 0.5], loop gain below 1, and total delay exact', () => {
    for (const brightness of [0.6, 1.0, 1.5]) {
      for (const note of NOTES) {
        const params = createVoiceParams({
          frequency: note.freq,
          sampleRate: SAMPLE_RATE,
          velocity: 1,
          brightness,
          config: AUDIO_CONFIG,
          seed: 1,
        })
        const omega = (2 * Math.PI * note.freq) / SAMPLE_RATE
        expect(params.filterS).toBeGreaterThanOrEqual(0)
        expect(params.filterS).toBeLessThanOrEqual(0.5)
        expect(params.loopGain).toBeLessThan(1)
        expect(params.loopGain).toBeLessThanOrEqual(AUDIO_CONFIG.loopGainMax + 1e-12)

        const totalDelay =
          params.delayLength +
          params.filterDelaySamples +
          params.allpassDelaySamples
        expect(Math.abs(totalDelay - SAMPLE_RATE / note.freq)).toBeLessThan(1e-6)

        const effectiveLoopGain =
          params.loopGain * filterMagnitude(params.filterS, omega)
        if (params.loopGain < AUDIO_CONFIG.loopGainMax - 1e-12) {
          expect(effectiveLoopGain).toBeCloseTo(params.targetLoopGain, 6)
        }
      }
    }
  })

  it('excitation is DC-free, uses a pluck-position comb in 0.13-0.2, and brighter plucks are brighter', () => {
    const note = NOTES.find((n) => n.name === 'C4')!
    const period = SAMPLE_RATE / note.freq
    for (const brightness of [0.6, 1.5]) {
      const params = createVoiceParams({
        frequency: note.freq,
        sampleRate: SAMPLE_RATE,
        velocity: 1.0,
        brightness,
        config: AUDIO_CONFIG,
        seed: 9,
      })
      expect(params.pluckPosition).toBeGreaterThanOrEqual(0.13)
      expect(params.pluckPosition).toBeLessThanOrEqual(0.2)
      expect(params.combDelaySamples / period).toBeGreaterThanOrEqual(0.13)
      expect(params.combDelaySamples / period).toBeLessThanOrEqual(0.2)

      const excitation = buildExcitation(params)
      let mean = 0
      let sumSquares = 0
      for (let i = 0; i < excitation.length; i += 1) {
        mean += excitation[i] ?? 0
        sumSquares += (excitation[i] ?? 0) ** 2
      }
      mean /= excitation.length
      expect(Math.abs(mean)).toBeLessThan(1e-5)
      expect(Math.sqrt(sumSquares / excitation.length)).toBeCloseTo(
        AUDIO_CONFIG.excitationRms,
        3,
      )
    }

    const softParams = createVoiceParams({
      frequency: note.freq,
      sampleRate: SAMPLE_RATE,
      velocity: 1,
      brightness: 0.6,
      config: AUDIO_CONFIG,
      seed: 9,
    })
    const hardParams = createVoiceParams({
      frequency: note.freq,
      sampleRate: SAMPLE_RATE,
      velocity: 1,
      brightness: 1.5,
      config: AUDIO_CONFIG,
      seed: 9,
    })
    expect(softParams.excitationCutoffHz).toBeLessThan(
      hardParams.excitationCutoffHz,
    )

    const centroids: number[] = []
    const ratios: number[] = []
    for (const brightness of [0.6, 1.0, 1.5]) {
      const buffer = renderVoiceMono(note.freq, {
        sampleRate: SAMPLE_RATE,
        durationSeconds: 1.0,
        velocity: 1.0,
        brightness,
        seed: 77,
        config: AUDIO_CONFIG,
      })
      centroids.push(spectralCentroid(buffer, SAMPLE_RATE))
      ratios.push(hfEnergyRatio(buffer, SAMPLE_RATE))
    }
    expect(centroids[1]!).toBeGreaterThan(centroids[0]!)
    expect(centroids[2]!).toBeGreaterThan(centroids[1]!)
    expect(ratios[1]!).toBeGreaterThan(ratios[0]!)
    expect(ratios[2]!).toBeGreaterThan(ratios[1]!)
  })

  it('adds broad body resonance peaks and a decorrelated stereo reverb tail', () => {
    expect(AUDIO_CONFIG.bodyPeaks.length).toBeGreaterThanOrEqual(2)
    expect(AUDIO_CONFIG.bodyPeaks.length).toBeLessThanOrEqual(3)
    for (const peakDef of AUDIO_CONFIG.bodyPeaks) {
      const atPeak = bodyMagnitudeAt(
        peakDef.frequencyHz,
        SAMPLE_RATE,
        AUDIO_CONFIG.bodyPeaks,
      )
      const below = bodyMagnitudeAt(
        peakDef.frequencyHz * 0.6,
        SAMPLE_RATE,
        AUDIO_CONFIG.bodyPeaks,
      )
      const above = bodyMagnitudeAt(
        peakDef.frequencyHz * 1.4,
        SAMPLE_RATE,
        AUDIO_CONFIG.bodyPeaks,
      )
      expect(atPeak).toBeGreaterThan(below)
      expect(atPeak).toBeGreaterThan(above)
    }

    const ir = generateReverbIR(SAMPLE_RATE, {
      durationSeconds: AUDIO_REVERB_DURATION_SECONDS,
      decayTauSeconds: AUDIO_REVERB_DECAY_TAU_SECONDS,
      earlyTaps: AUDIO_REVERB_EARLY_TAPS,
      peak: AUDIO_REVERB_IR_PEAK,
      seed: AUDIO_REVERB_SEED,
    })
    expect(ir.left.length).toBeGreaterThan(0)
    expect(ir.left.length).toBe(ir.right.length)
    let dot = 0
    let energyL = 0
    let energyR = 0
    for (let i = 0; i < ir.left.length; i += 1) {
      const l = ir.left[i] ?? 0
      const r = ir.right[i] ?? 0
      dot += l * r
      energyL += l * l
      energyR += r * r
    }
    const correlation = dot / Math.sqrt(Math.max(1e-20, energyL * energyR))
    expect(Math.abs(correlation)).toBeLessThan(0.2)

    const quarter = Math.floor(ir.left.length / 4)
    let early = 0
    let late = 0
    for (let i = 0; i < quarter; i += 1) {
      early += (ir.left[i] ?? 0) ** 2
      late += (ir.left[ir.left.length - 1 - i] ?? 0) ** 2
    }
    expect(late).toBeLessThan(early)
  })

  it('fades a voice to silence in about 10 ms without a jump', () => {
    const params = createVoiceParams({
      frequency: 261.625565300599,
      sampleRate: SAMPLE_RATE,
      velocity: 1,
      brightness: 1,
      config: AUDIO_CONFIG,
      seed: 5,
    })
    const reference = new KarplusVoice(params)
    const faltered = new KarplusVoice(params)
    let peakBefore = 0
    for (let i = 0; i < 2000; i += 1) {
      reference.processSample()
      const value = faltered.processSample()
      if (i > 1500) peakBefore = Math.max(peakBefore, Math.abs(value))
    }
    faltered.startFade(0.01)
    const fadeSamples = Math.round(0.01 * SAMPLE_RATE)
    const firstRef = reference.processSample()
    const firstFaded = faltered.processSample()
    expect(Math.abs(firstFaded - firstRef)).toBeLessThan(0.01)
    let maxDuringFade = 0
    for (let i = 1; i < fadeSamples - 1; i += 1) {
      reference.processSample()
      const faded = faltered.processSample()
      expect(Number.isFinite(faded)).toBe(true)
      maxDuringFade = Math.max(maxDuringFade, Math.abs(faded))
    }
    expect(maxDuringFade).toBeLessThanOrEqual(peakBefore + 1e-6)
    expect(faltered.active).toBe(true)
    const last = faltered.processSample()
    expect(Math.abs(last)).toBeLessThan(0.02)
    expect(faltered.active).toBe(false)
    expect(faltered.processSample()).toBe(0)
    expect(faltered.processSample()).toBe(0)
  })

  it('pans voices with equal-power gains', () => {
    const center = panGains(0)
    const left = panGains(-1)
    const right = panGains(1)
    expect(center.left).toBeCloseTo(Math.SQRT1_2, 6)
    expect(center.right).toBeCloseTo(Math.SQRT1_2, 6)
    expect(left.left).toBeCloseTo(1, 6)
    expect(left.right).toBeCloseTo(0, 6)
    expect(right.left).toBeCloseTo(0, 6)
    expect(right.right).toBeCloseTo(1, 6)
  })
})
