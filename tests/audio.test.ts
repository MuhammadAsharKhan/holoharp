import { describe, expect, it } from 'vitest'
import { NOTES } from '../src/audio/scale'
import { renderKarplusStrong } from '../src/audio/karplusStrong'

const SAMPLE_RATE = 44100
const DURATION = 2.0 // seconds

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Estimate fundamental frequency via autocorrelation with mean removal. */
function estimateFrequency(buffer: Float32Array, sampleRate: number): number {
  // Use the first quarter-second where the signal is strongest
  const segLen = Math.min(buffer.length, Math.floor(0.25 * sampleRate))
  const minLag = Math.floor(sampleRate / 1500) // ~1.5 kHz max
  const maxLag = Math.min(Math.floor(sampleRate / 55), Math.floor(segLen / 2)) // ~55 Hz min

  // Remove mean
  let mean = 0
  for (let i = 0; i < segLen; i += 1) mean += buffer[i]!
  mean /= segLen

  // Energy of the de-meaned segment (for normalization)
  let energy = 0
  for (let i = 0; i < segLen; i += 1) {
    const d = buffer[i]! - mean
    energy += d * d
  }
  if (energy === 0) return 0

  let bestLag = minLag
  let bestCorr = -1

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0
    for (let i = 0; i < segLen - lag; i += 1) {
      sum += (buffer[i]! - mean) * (buffer[i + lag]! - mean)
    }
    const corr = sum / energy
    if (corr > bestCorr) {
      bestCorr = corr
      bestLag = lag
    }
  }

  return sampleRate / bestLag
}

/** Cents difference between two frequencies. */
function cents(f1: number, f2: number): number {
  return 1200 * Math.log2(f1 / f2)
}

/** RMS of a buffer. */
function rms(buffer: Float32Array): number {
  let sum = 0
  for (let i = 0; i < buffer.length; i += 1) {
    sum += buffer[i]! * buffer[i]!
  }
  return Math.sqrt(sum / buffer.length)
}

/** Peak absolute value. */
function peak(buffer: Float32Array): number {
  let p = 0
  for (let i = 0; i < buffer.length; i += 1) {
    const a = Math.abs(buffer[i]!)
    if (a > p) p = a
  }
  return p
}

/** Peak in a sub-range [start, end). */
function peakRange(buffer: Float32Array, start: number, end: number): number {
  let p = 0
  for (let i = start; i < end && i < buffer.length; i += 1) {
    const a = Math.abs(buffer[i]!)
    if (a > p) p = a
  }
  return p
}

/** RMS of a sub-range [start, end). */
function rmsRange(buffer: Float32Array, start: number, end: number): number {
  let sum = 0
  let count = 0
  for (let i = start; i < end && i < buffer.length; i += 1) {
    sum += buffer[i]! * buffer[i]!
    count += 1
  }
  return count > 0 ? Math.sqrt(sum / count) : 0
}

/** Simple iterative FFT for real input. Returns magnitude spectrum. */
function fftMagnitude(samples: Float32Array): Float32Array {
  const N = samples.length
  const re = new Float32Array(N)
  const im = new Float32Array(N)
  for (let i = 0; i < N; i += 1) re[i] = samples[i]!

  // Bit-reversal permutation
  let j = 0
  for (let i = 0; i < N; i += 1) {
    if (i < j) {
      const t = re[i]!; re[i] = re[j]!; re[j] = t
      const u = im[i]!; im[i] = im[j]!; im[j] = u
    }
    let m = N >> 1
    while (m >= 1 && j >= m) { j -= m; m >>= 1 }
    j += m
  }

  // Cooley-Tukey decimation-in-time
  for (let len = 2; len <= N; len <<= 1) {
    const angleStep = -2 * Math.PI / len
    for (let i = 0; i < N; i += len) {
      for (let k = 0; k < len / 2; k += 1) {
        const angle = angleStep * k
        const wre = Math.cos(angle)
        const wim = Math.sin(angle)
        const idx = i + k + len / 2
        const ure = re[idx]! * wre - im[idx]! * wim
        const uim = re[idx]! * wim + im[idx]! * wre
        re[idx] = re[i + k]! - ure
        im[idx] = im[i + k]! - uim
        re[i + k] = re[i + k]! + ure
        im[i + k] = im[i + k]! + uim
      }
    }
  }

  const mag = new Float32Array(N / 2 + 1)
  for (let k = 0; k <= N / 2; k += 1) {
    mag[k] = Math.sqrt(re[k]! * re[k]! + im[k]! * im[k]!)
  }
  return mag
}

/** Spectral centroid in Hz, computed on the first fftSize samples. */
function spectralCentroid(buffer: Float32Array, sampleRate: number): number {
  const fftSize = 1024
  // Use the beginning of the buffer where the signal is strongest
  const start = 0

  // Apply Hann window
  const windowed = new Float32Array(fftSize)
  for (let i = 0; i < fftSize; i += 1) {
    windowed[i] =
      buffer[start + i]! *
      0.5 *
      (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)))
  }

  const mag = fftMagnitude(windowed)

  let weightedSum = 0
  let magSum = 0
  for (let k = 1; k <= fftSize / 2; k += 1) {
    const freq = (k * sampleRate) / fftSize
    weightedSum += freq * mag[k]!
    magSum += mag[k]!
  }

  return magSum > 0 ? weightedSum / magSum : 0
}

/** HF energy ratio: energy above sr/4 divided by total spectral energy. */
function hfEnergyRatio(buffer: Float32Array, sampleRate: number): number {
  const fftSize = 1024
  const start = 0

  // Apply Hann window
  const windowed = new Float32Array(fftSize)
  for (let i = 0; i < fftSize; i += 1) {
    windowed[i] =
      buffer[start + i]! *
      0.5 *
      (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)))
  }

  const mag = fftMagnitude(windowed)

  let lowEnergy = 0
  let highEnergy = 0
  for (let k = 1; k <= fftSize / 2; k += 1) {
    const m = mag[k]!
    const freq = (k * sampleRate) / fftSize
    const e = m * m
    if (freq < sampleRate / 4) {
      lowEnergy += e
    } else {
      highEnergy += e
    }
  }

  const total = lowEnergy + highEnergy
  return total > 0 ? highEnergy / total : 0
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('karplus-strong (pure renderer)', () => {
  it('renders all 24 notes without NaN', () => {
    for (let i = 0; i < NOTES.length; i += 1) {
      const note = NOTES[i]!
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: 1.0,
        brightness: 1.0,
      })
      expect(buf.length).toBeGreaterThan(0)
      for (let j = 0; j < buf.length; j += 100) {
        expect(Number.isFinite(buf[j]!)).toBe(true)
      }
      // Peak must not exceed 1.0 (normalized to 0.9)
      expect(peak(buf)).toBeLessThanOrEqual(1.0)
    }
  })

  it('pitch accuracy < 10 cents for C2, C4, C6', () => {
    // Scale notes: C2=index 0, C4=index 10, C6=index 20
    const testCases: Array<{ noteIndex: number; expectedHz: number }> = [
      { noteIndex: 0, expectedHz: 65.40639132514966 },   // C2
      { noteIndex: 10, expectedHz: 261.625565300599 },    // C4
      { noteIndex: 20, expectedHz: 1046.5022612023945 },  // C6
    ]

    for (const { noteIndex, expectedHz } of testCases) {
      const note = NOTES[noteIndex]!
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: 1.0,
        brightness: 1.0,
      })
      const estimated = estimateFrequency(buf, SAMPLE_RATE)
      const err = Math.abs(cents(estimated, expectedHz))
      expect(err).toBeLessThan(10)
    }
  })

  it('decay drops below -40 dB within 0.8 seconds', () => {
    const note = NOTES[12]! // mid-range note (Eb4)
    const buf = renderKarplusStrong(note.freq, {
      sampleRate: SAMPLE_RATE,
      duration: DURATION,
      velocity: 1.0,
      brightness: 1.0,
    })

    // Initial level: peak of the first 50 ms
    const initialPeak = peakRange(buf, 0, Math.floor(0.05 * SAMPLE_RATE))

    // Level at 0.8 s: RMS of the 0.75 s – 0.8 s window
    const t08 = Math.floor(0.8 * SAMPLE_RATE)
    const levelAt08 = rmsRange(buf, t08 - Math.floor(0.05 * SAMPLE_RATE), t08)

    const dropDb = 20 * Math.log10(initialPeak / levelAt08)
    expect(dropDb).toBeGreaterThan(40)
  })

  it('8 simultaneous voices do not clip when mixed', () => {
    const noteIndices = [0, 3, 6, 9, 12, 15, 18, 21]
    const mixed = new Float32Array(Math.floor(DURATION * SAMPLE_RATE))

    for (const ni of noteIndices) {
      const note = NOTES[ni]!
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: 0.8,
        brightness: 1.0,
      })
      for (let i = 0; i < mixed.length; i += 1) {
        mixed[i]! += buf[i]! / noteIndices.length
      }
    }

    expect(peak(mixed)).toBeLessThanOrEqual(1.0)
  })

  it('velocity scales RMS monotonically', () => {
    const note = NOTES[12]!
    const rmsValues: number[] = []

    for (const vel of [0.25, 0.5, 0.75, 1.0]) {
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: vel,
        brightness: 1.0,
        normalize: false,
      })
      rmsValues.push(rms(buf))
    }

    // RMS should increase with velocity
    expect(rmsValues[1]!).toBeGreaterThan(rmsValues[0]!)
    expect(rmsValues[2]!).toBeGreaterThan(rmsValues[1]!)
    expect(rmsValues[3]!).toBeGreaterThan(rmsValues[2]!)

    // Roughly linear: doubling velocity should roughly double RMS
    const ratio1 = rmsValues[1]! / rmsValues[0]! // 0.5 / 0.25
    expect(ratio1).toBeGreaterThan(1.5)
    expect(ratio1).toBeLessThan(3)
  })

  it('higher brightness produces higher spectral centroid', () => {
    const note = NOTES[12]!
    const centroids: number[] = []

    for (const bri of [0.6, 1.0, 1.5]) {
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: 1.0,
        brightness: bri,
      })
      centroids.push(spectralCentroid(buf, SAMPLE_RATE))
    }

    expect(centroids[1]!).toBeGreaterThan(centroids[0]!) // 1.0 > 0.6
    expect(centroids[2]!).toBeGreaterThan(centroids[1]!) // 1.5 > 1.0
  })

  it('higher brightness produces higher HF energy ratio', () => {
    const note = NOTES[12]!
    const ratios: number[] = []

    for (const bri of [0.6, 1.0, 1.5]) {
      const buf = renderKarplusStrong(note.freq, {
        sampleRate: SAMPLE_RATE,
        duration: DURATION,
        velocity: 1.0,
        brightness: bri,
      })
      ratios.push(hfEnergyRatio(buf, SAMPLE_RATE))
    }

    expect(ratios[1]!).toBeGreaterThan(ratios[0]!) // 1.0 > 0.6
    expect(ratios[2]!).toBeGreaterThan(ratios[1]!) // 1.5 > 1.0
  })
})
