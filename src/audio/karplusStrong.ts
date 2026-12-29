/**
 * Pure Karplus-Strong string synthesis.
 *
 * Renders a single plucked-string note into a mono Float32Array.
 * No external dependencies, no Web Audio API — purely mathematical.
 *
 * Algorithm:
 *   - Delay line of length N = floor(sampleRate / frequency)
 *   - All-pass fractional delay: C = (1 - frac) / (1 + frac)
 *   - Loop filter: weighted two-point average (brightness controls coefficient)
 *   - Excitation: burst of white noise into the delay line
 *   - Output normalized so peak absolute value <= 0.9
 *
 * @param frequency - Fundamental frequency in Hz
 * @param opts.sampleRate - Audio sample rate (Hz)
 * @param opts.duration - Render duration in seconds
 * @param opts.velocity - Pluck velocity 0..1 (amplitude of excitation)
 * @param opts.brightness - Brightness 0.6..1.5 (higher = brighter/slower decay)
 * @returns Mono audio buffer as Float32Array
 */
export interface KarplusStrongOptions {
  sampleRate: number
  duration: number
  velocity: number
  brightness: number
  /** Disable peak normalization (useful for testing velocity scaling). Default true. */
  normalize?: boolean
}

export function renderKarplusStrong(
  frequency: number,
  opts: KarplusStrongOptions,
): Float32Array {
  const { sampleRate, duration, velocity, brightness } = opts
  const numSamples = Math.floor(duration * sampleRate)
  const buffer = new Float32Array(numSamples)
  if (numSamples === 0 || frequency <= 0) return buffer

  // --- Delay line ---------------------------------------------------------
  const Nfloat = sampleRate / frequency
  const N = Math.max(8, Math.floor(Nfloat))
  const frac = Nfloat - N
  const allPassC = (1 - frac) / (1 + frac)

  // --- Loop filter coefficient (brightness) -------------------------------
  // brightness 0.6 -> 0.50 (standard KS average, darker/faster decay)
  // brightness 1.5 -> 0.90 (less filtering, brighter/slower decay)
  const loopCoeff = Math.max(
    0.1,
    Math.min(0.95, 0.5 + (brightness - 0.6) * (0.4 / 0.9)),
  )

  // --- Exponential decay (brightness controls decay time) -----------------
  // brightness 0.6 -> ~0.10 s decay time (darker, faster decay)
  // brightness 1.5 -> ~0.22 s decay time (brighter, slower decay)
  const decayTimeSec = 0.10 + (brightness - 0.6) * (0.12 / 0.9)
  const decayPerSample = Math.exp(-1 / (decayTimeSec * sampleRate))

  // --- Excitation: white noise burst into delay line ----------------------
  const delayLine = new Float32Array(N)
  for (let i = 0; i < N; i += 1) {
    delayLine[i] = (Math.random() * 2 - 1) * velocity
  }

  // --- All-pass fractional delay state ------------------------------------
  let xPrev = 0 // previous all-pass input
  let yPrev = 0 // previous all-pass output

  let readPos = 0

  // Output envelope: guarantees exponential decay regardless of loop-filter
  // behaviour (the loop filter can compensate for decayPerSample at certain
  // frequencies, so we apply the envelope to the output as well).
  const envAttack = 0.005 // 5 ms attack to avoid clicks

  for (let i = 0; i < numSamples; i += 1) {
    // Read from delay line (integer delay of N samples)
    const x = delayLine[readPos]!

    // All-pass fractional delay: y = -C*x + x_prev + C*y_prev
    const y = -allPassC * x + xPrev + allPassC * yPrev
    xPrev = x
    yPrev = y

    // Output sample with exponential decay envelope
    const t = i / sampleRate
    const envelope = Math.exp(-t / decayTimeSec)
    // Short attack ramp to avoid clicks at note onset
    const attackRamp = Math.min(1, i / (envAttack * sampleRate))
    buffer[i] = y * envelope * attackRamp

    // Loop filter: weighted two-point average
    const nextPos = (readPos + 1) % N
    const filtered =
      loopCoeff * delayLine[readPos]! + (1 - loopCoeff) * delayLine[nextPos]!
    delayLine[readPos] = filtered * decayPerSample

    // Advance read position
    readPos = nextPos
  }

  // --- Normalize peak <= 0.9 ----------------------------------------------
  const doNormalize = opts.normalize !== false
  if (doNormalize) {
    let peak = 0
    for (let i = 0; i < numSamples; i += 1) {
      const abs = Math.abs(buffer[i]!)
      if (abs > peak) peak = abs
    }
    if (peak > 0) {
      const scale = Math.min(1, 0.9 / peak)
      for (let i = 0; i < numSamples; i += 1) {
        buffer[i]! *= scale
      }
    }
  }

  return buffer
}
