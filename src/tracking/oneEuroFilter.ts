import type { Point2D } from './coordinateMapper'

export interface OneEuroConfig {
  /** Hz: minimum cutoff; lower smooths slow movement more. */
  readonly minCutoff: number
  /** Hz per normalized unit/s: speed coefficient; higher reduces fast-motion lag. */
  readonly beta: number
  /** Hz: derivative cutoff; lower smooths the estimated speed more. */
  readonly dCutoff: number
}

function smoothingAlpha(cutoffHz: number, dtSeconds: number): number {
  const cutoff = Math.max(cutoffHz, 1e-6)
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dtSeconds)
}

/** Scalar One Euro filter; timestamps are real detection times in milliseconds. */
export class OneEuroFilter {
  private initialized = false
  private lastTimestampMs = 0
  private previousRaw = 0
  private previousFiltered = 0
  private previousDerivative = 0

  filter(value: number, timestampMs: number, config: OneEuroConfig): number {
    if (!this.initialized) {
      this.initialized = true
      this.lastTimestampMs = timestampMs
      this.previousRaw = value
      this.previousFiltered = value
      this.previousDerivative = 0
      return value
    }

    const dtSeconds = (timestampMs - this.lastTimestampMs) / 1000
    if (!(dtSeconds > 0)) return this.previousFiltered

    const rawDerivative = (value - this.previousRaw) / dtSeconds
    const derivativeAlpha = smoothingAlpha(config.dCutoff, dtSeconds)
    const derivative =
      derivativeAlpha * rawDerivative +
      (1 - derivativeAlpha) * this.previousDerivative

    const cutoff = config.minCutoff + config.beta * Math.abs(derivative)
    const valueAlpha = smoothingAlpha(cutoff, dtSeconds)
    const filtered =
      valueAlpha * value + (1 - valueAlpha) * this.previousFiltered

    this.lastTimestampMs = timestampMs
    this.previousRaw = value
    this.previousFiltered = filtered
    this.previousDerivative = derivative
    return filtered
  }
}

export type MutablePoint = { x: number; y: number }

/** One Euro filter for all 21 landmarks of one stable hand ID. */
export class OneEuroLandmarkFilter {
  private readonly xFilters: OneEuroFilter[]
  private readonly yFilters: OneEuroFilter[]

  constructor(landmarkCount = 21) {
    this.xFilters = Array.from({ length: landmarkCount }, () => new OneEuroFilter())
    this.yFilters = Array.from({ length: landmarkCount }, () => new OneEuroFilter())
  }

  filter(
    input: readonly Point2D[],
    timestampMs: number,
    config: OneEuroConfig,
    output: readonly MutablePoint[],
    count = Math.min(input.length, this.xFilters.length),
  ): void {
    const limit = Math.min(count, this.xFilters.length, output.length)
    for (let i = 0; i < limit; i += 1) {
      const point = input[i]
      const target = output[i]
      if (!point || !target) continue
      target.x = this.xFilters[i]!.filter(point.x, timestampMs, config)
      target.y = this.yFilters[i]!.filter(point.y, timestampMs, config)
    }
  }
}
